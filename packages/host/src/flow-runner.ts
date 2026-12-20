import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ContractDiagnostic, TypedValue } from "@open-scraping/contracts";
import { STAGE_NAMES, WaitingBoundedQueue, createFlowRun, validateStageCapacity } from "@open-scraping/core";
import type { FlowInvoker, FlowRunSnapshot, SharedScheduler, WaitClock } from "@open-scraping/core";
import type { OperationCancel, OperationRequest, OperationResult } from "@open-scraping/contracts";
import { ComponentWorkerHost } from "./component-host.js";
import type { ComponentWorkerHostOptions, HostOperationEvent } from "./component-host.js";
import { ComponentRegistry } from "./registry.js";

export interface RunFlowOptions {
  manifest_paths: readonly string[];
  run_id: string;
  host_options?: ComponentWorkerHostOptions;
  on_event?: (event: HostOperationEvent) => void;
  /** 実行時入力。名前→TypedValue。フロー定義の inputs[名前].value を置き換える */
  inputs?: Record<string, TypedValue>;
  /** 共有する registry。省略時は実行ごとに新規作成する */
  registry?: ComponentRegistry;
  /** 共有スケジューラ。渡すと resource_keys を持つノードの実行前にリースを取る */
  scheduler?: SharedScheduler;
  /**
   * 段の名前→容量設定。node.stage が一致するノードの同時実行数を capacity で抑える。
   * 各設定は validateStageCapacity で検証する。max_memory_bytes はこの段階では検査しない（対象外）
   */
  stage_capacity?: Record<string, StageCapacitySetting>;
  /** 段の待機に使う時計。省略時は実時間。試験用 */
  stage_wait_clock?: WaitClock;
}

export interface StageCapacitySetting {
  capacity: number;
  max_memory_bytes: number;
  wait_timeout_ms: number;
}

export type RunFlowStage = "register" | "resolve" | "inputs" | "plan" | "execute";

export type RunFlowResult =
  | { ok: true; snapshot: FlowRunSnapshot }
  | {
      ok: false;
      stage: RunFlowStage;
      reason: string;
      diagnostics: ContractDiagnostic[];
      snapshot?: FlowRunSnapshot;
    };

/**
 * {
 *   "責務": "manifest パス（manifest.json 本体、または manifest.json を含むディレクトリ）を実ファイルのパスへ正規化する",
 *   "処理": "ディレクトリなら manifest.json を連結し、それ以外はそのまま返す。stat 失敗時はそのまま返し読込側で失敗させる",
 *   "引数": { "path": "manifest.json またはそれを含むディレクトリのパス" },
 *   "戻り値": "manifest.json のパス"
 * }
 */
async function resolveManifestPath(path: string): Promise<string> {
  try {
    return (await stat(path)).isDirectory() ? join(path, "manifest.json") : path;
  } catch {
    return path;
  }
}

/**
 * {
 *   "責務": "実行時入力をフロー定義の inputs へ注入した複製を作る",
 *   "処理": "inputs が無ければ元のまま返す。あれば flow を複製し、各名前の存在と型一致を検査して value を置換する",
 *   "引数": { "flowJson": "フロー定義", "inputs": "名前→TypedValue" },
 *   "戻り値": "{ ok:true, flow } または { ok:false, reason }"
 * }
 */
function injectInputs(
  flowJson: unknown,
  inputs: Record<string, TypedValue> | undefined
): { ok: true; flow: unknown } | { ok: false; reason: string } {
  if (inputs === undefined || Object.keys(inputs).length === 0) return { ok: true, flow: flowJson };
  const flow = structuredClone(flowJson) as { inputs?: Record<string, TypedValue> } | null;
  const declared = flow !== null && typeof flow === "object" ? flow.inputs : undefined;
  for (const [name, given] of Object.entries(inputs)) {
    const target = declared !== undefined && Object.hasOwn(declared, name) ? declared[name] : undefined;
    if (declared === undefined || target === undefined) {
      return { ok: false, reason: `unknown flow input: ${name}` };
    }
    if (given === null || typeof given !== "object" || given.type !== target.type) {
      return {
        ok: false,
        reason: `input type mismatch for ${name}: expected ${target.type}, got ${String(given?.type)}`
      };
    }
    target.value = structuredClone(given.value);
  }
  return { ok: true, flow };
}

/**
 * {
 *   "責務": "ノードの resource_keys に基づき、実行前に共有スケジューラのリースを取る invoker の包み",
 *   "処理": "invoke で resource_keys があれば acquire し、完了（成功・失敗・例外）で必ず release する。acquire の拒否・取消は例外として投げ、ノードを failed にさせる。cancel は待機中の要求も取り消して内側へ渡す",
 *   "フィールド": { "inner": "実際に部品を呼ぶ invoker", "scheduler": "共有スケジューラ", "keysByNode": "ノードID→resource_keys" },
 *   "補足": "resource_keys が無いノードは内側へそのまま委譲する。request_id は run_id とノードIDから作る"
 * }
 */
class SchedulingInvoker implements FlowInvoker {
  readonly #inner: FlowInvoker;
  readonly #scheduler: SharedScheduler;
  readonly #keysByNode: ReadonlyMap<string, string[]>;
  readonly #pendingByOperation = new Map<string, string>();

  constructor(inner: FlowInvoker, scheduler: SharedScheduler, keysByNode: ReadonlyMap<string, string[]>) {
    this.#inner = inner;
    this.#scheduler = scheduler;
    this.#keysByNode = keysByNode;
  }

  /**
   * {
   *   "責務": "ノードを実行する直前にリースを取り、終了時に解放する",
   *   "処理": "resource_keys が無ければ委譲のみ。あれば acquire し、try/finally で release する",
   *   "引数": { "request": "操作要求" },
   *   "戻り値": "内側の invoker の結果",
   *   "エラー": "acquire が拒否・取消されたらその例外をそのまま投げる"
   * }
   */
  async invoke(request: OperationRequest): Promise<OperationResult> {
    const keys = request.node_id === undefined ? undefined : this.#keysByNode.get(request.node_id);
    if (keys === undefined || keys.length === 0) return this.#inner.invoke(request);
    const requestId = schedulerRequestId(request);
    this.#pendingByOperation.set(request.operation_id, requestId);
    let lease;
    try {
      lease = await this.#scheduler.acquire({ request_id: requestId, resource_keys: keys });
    } finally {
      this.#pendingByOperation.delete(request.operation_id);
    }
    try {
      return await this.#inner.invoke(request);
    } finally {
      lease.release();
    }
  }

  /**
   * {
   *   "責務": "取消を待機中のリース要求と内側の invoker へ伝える",
   *   "引数": { "request": "取消要求" },
   *   "戻り値": "内側の cancel の完了"
   * }
   */
  async cancel(request: OperationCancel): Promise<void> {
    const requestId = this.#pendingByOperation.get(request.operation_id);
    if (requestId !== undefined) this.#scheduler.cancel(requestId, "operation cancelled");
    await this.#inner.cancel(request);
  }
}

/**
 * {
 *   "責務": "スケジューラ要求IDを作る",
 *   "処理": "run_id とノードIDを連結する",
 *   "引数": { "request": "操作要求" },
 *   "戻り値": "run_id とノードIDから決まる一意な文字列"
 * }
 */
function schedulerRequestId(request: OperationRequest): string {
  return `${request.run_id ?? ""}:${request.node_id ?? ""}`;
}

/**
 * {
 *   "責務": "段の容量上限を実行前に効かせる invoker の包み（状態は runFlow ごと）",
 *   "処理": "ノードに stage があり設定があれば、WaitingBoundedQueue で枠を取る。満杯なら wait_timeout_ms まで待ち、時間切れは stage_capacity_timeout で投げる。完了で必ず枠を返す",
 *   "フィールド": { "inner": "内側の invoker", "stageByNode": "ノードID→段名", "queues": "段名→枠キュー", "timeouts": "段名→待機ms" },
 *   "補足": "stage が無い・設定が無いノードは委譲のみ"
 * }
 */
class StageCapacityInvoker implements FlowInvoker {
  readonly #inner: FlowInvoker;
  readonly #stageByNode: ReadonlyMap<string, string>;
  readonly #queues = new Map<string, WaitingBoundedQueue<number>>();
  readonly #timeouts = new Map<string, number>();

  constructor(
    inner: FlowInvoker,
    stageByNode: ReadonlyMap<string, string>,
    settings: Record<string, StageCapacitySetting>,
    clock: WaitClock | undefined
  ) {
    this.#inner = inner;
    this.#stageByNode = stageByNode;
    for (const [name, setting] of Object.entries(settings)) {
      this.#queues.set(name, new WaitingBoundedQueue<number>(setting.capacity, clock));
      this.#timeouts.set(name, setting.wait_timeout_ms);
    }
  }

  /**
   * {
   *   "責務": "段の枠を取ってからノードを実行し、終了時に枠を返す",
   *   "引数": { "request": "操作要求" },
   *   "戻り値": "内側の invoker の結果",
   *   "エラー": "待機が時間切れなら stage_capacity_timeout を含む Error を投げる"
   * }
   */
  async invoke(request: OperationRequest): Promise<OperationResult> {
    const stage = request.node_id === undefined ? undefined : this.#stageByNode.get(request.node_id);
    const queue = stage === undefined ? undefined : this.#queues.get(stage);
    if (stage === undefined || queue === undefined) return this.#inner.invoke(request);
    const offered = await queue.offerWait(1, this.#timeouts.get(stage) ?? 0);
    if (!offered.ok) throw new Error(`stage_capacity_timeout: stage ${stage}`);
    try {
      return await this.#inner.invoke(request);
    } finally {
      queue.take();
    }
  }

  /**
   * {
   *   "責務": "取消を内側の invoker へ渡す",
   *   "引数": { "request": "取消要求" },
   *   "戻り値": "内側の cancel の完了"
   * }
   */
  async cancel(request: OperationCancel): Promise<void> {
    await this.#inner.cancel(request);
  }
}

/**
 * {
 *   "責務": "フロー定義から stage を持つノードの対応表を作る",
 *   "引数": { "flowJson": "フロー定義" },
 *   "戻り値": "ノードID→段名（空でない文字列のみ）"
 * }
 */
function collectStages(flowJson: unknown): Map<string, string> {
  const map = new Map<string, string>();
  const nodes = (flowJson as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return map;
  for (const node of nodes as Array<{ id?: unknown; stage?: unknown }>) {
    if (typeof node?.id === "string" && typeof node.stage === "string" && node.stage.length > 0) {
      map.set(node.id, node.stage);
    }
  }
  return map;
}

/**
 * {
 *   "責務": "段ごとの単一設定を validateStageCapacity で検証する",
 *   "処理": "同じ設定を4段へ複製して検証にかける（4段の揃いを満たすため）",
 *   "引数": { "settings": "段名→設定" },
 *   "戻り値": "null なら正常、文字列なら失敗理由"
 * }
 */
function checkStageSettings(settings: Record<string, StageCapacitySetting>): string | null {
  for (const [name, setting] of Object.entries(settings)) {
    const result = validateStageCapacity(
      STAGE_NAMES.map((stage) => ({ ...(setting as object), stage }))
    );
    if (!result.ok) return `stage_capacity.${name}: ${result.reason}`;
  }
  return null;
}

/**
 * {
 *   "責務": "フロー定義から resource_keys を持つノードの対応表を作る",
 *   "引数": { "flowJson": "フロー定義" },
 *   "戻り値": "ノードID→resource_keys（空でないものだけ）"
 * }
 */
function collectResourceKeys(flowJson: unknown): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const nodes = (flowJson as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return map;
  for (const node of nodes as Array<{ id?: unknown; resource_keys?: unknown }>) {
    if (typeof node?.id === "string" && Array.isArray(node.resource_keys) && node.resource_keys.length > 0) {
      map.set(node.id, node.resource_keys as string[]);
    }
  }
  return map;
}

/**
 * {
 *   "責務": "フロー定義から内製部品を実際にワーカー起動して実行する入口",
 *   "処理": "manifest を登録、フローの部品束縛を解決、実行用invokerを作成、フロー実行を開始し、終了後にinvokerを停止する。失敗は例外にせず値で返す",
 *   "引数": { "flowJson": "フロー定義(FlowConfig)", "options": "manifest_paths(登録する部品)、run_id、host_options(ホスト設定)、on_event(イベント通知)" },
 *   "戻り値": "成功/失敗が終端状態に達した実行は { ok:true, snapshot }。登録・解決・計画・実行のいずれかが失敗なら { ok:false, stage, reason, diagnostics, snapshot? }。フロー自体が failed/stopped の場合も ok:false で snapshot を付ける",
 *   "副作用": "ワーカープロセスを起動する",
 *   "補足": "options.inputs の値でフローの inputs を置換（元の flowJson は変更しない）。未知の名前・型不一致は stage inputs の失敗値。実行中は markRunUsage で使用中部品を保護し、終了時に releaseRun する"
 * }
 */
export async function runFlow(
  flowJson: unknown,
  options: RunFlowOptions
): Promise<RunFlowResult> {
  const registry = options.registry ?? new ComponentRegistry();

  // 各 manifest を順に登録する
  for (const raw of options.manifest_paths) {
    const manifestPath = await resolveManifestPath(raw);
    const registered = await registry.registerFromFile(manifestPath, dirname(manifestPath));
    if (!registered.ok) {
      return {
        ok: false,
        stage: "register",
        reason: registered.diagnostics[0]?.message ?? "manifest registration failed",
        diagnostics: registered.diagnostics
      };
    }
  }

  const injected = injectInputs(flowJson, options.inputs);
  if (!injected.ok) {
    return { ok: false, stage: "inputs", reason: injected.reason, diagnostics: [] };
  }
  flowJson = injected.flow;

  const bindings = registry.resolveFlowBindings(flowJson);
  if (!bindings.ok) {
    return {
      ok: false,
      stage: "resolve",
      reason: bindings.diagnostics[0]?.message ?? "flow binding resolution failed",
      diagnostics: bindings.diagnostics
    };
  }

  const stageError =
    options.stage_capacity === undefined ? null : checkStageSettings(options.stage_capacity);
  if (stageError !== null) {
    return { ok: false, stage: "plan", reason: stageError, diagnostics: [] };
  }

  registry.markRunUsage(options.run_id, bindings.value);
  const host = new ComponentWorkerHost(registry, options.host_options ?? {});
  const invoker = host.createRunInvoker(bindings.value, {
    run_id: options.run_id,
    ...(options.on_event === undefined ? {} : { on_event: options.on_event })
  });

  try {
    const keysByNode = options.scheduler === undefined ? new Map<string, string[]>() : collectResourceKeys(flowJson);
    const scheduled: FlowInvoker =
      options.scheduler !== undefined && keysByNode.size > 0
        ? new SchedulingInvoker(invoker, options.scheduler, keysByNode)
        : invoker;
    const stageByNode = options.stage_capacity === undefined ? new Map<string, string>() : collectStages(flowJson);
    const flowInvoker: FlowInvoker =
      options.stage_capacity !== undefined && stageByNode.size > 0
        ? new StageCapacityInvoker(scheduled, stageByNode, options.stage_capacity, options.stage_wait_clock)
        : scheduled;
    const run = createFlowRun(flowJson, flowInvoker, { run_id: options.run_id });
    if (!run.ok) {
      return {
        ok: false,
        stage: "plan",
        reason: run.diagnostics[0]?.message ?? "flow plan creation failed",
        diagnostics: run.diagnostics
      };
    }

    const snapshot = await run.value.start();
    if (snapshot.status === "succeeded") return { ok: true, snapshot };

    const failedNode = Object.values(snapshot.nodes).find((node) => node.error !== undefined);
    return {
      ok: false,
      stage: "execute",
      reason: failedNode?.error?.message ?? `flow finished with status ${snapshot.status}`,
      diagnostics: [],
      snapshot
    };
  } catch (error) {
    return {
      ok: false,
      stage: "execute",
      reason: error instanceof Error ? error.message : String(error),
      diagnostics: []
    };
  } finally {
    registry.releaseRun(options.run_id);
    await invoker.shutdown();
  }
}
