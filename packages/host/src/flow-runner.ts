import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ContractDiagnostic, TypedValue } from "@open-scraping/contracts";
import { createFlowRun } from "@open-scraping/core";
import type { FlowRunSnapshot } from "@open-scraping/core";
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

  registry.markRunUsage(options.run_id, bindings.value);
  const host = new ComponentWorkerHost(registry, options.host_options ?? {});
  const invoker = host.createRunInvoker(bindings.value, {
    run_id: options.run_id,
    ...(options.on_event === undefined ? {} : { on_event: options.on_event })
  });

  try {
    const run = createFlowRun(flowJson, invoker, { run_id: options.run_id });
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
