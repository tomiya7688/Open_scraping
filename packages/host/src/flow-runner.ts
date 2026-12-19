import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ContractDiagnostic } from "@open-scraping/contracts";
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
}

export type RunFlowStage = "register" | "resolve" | "plan" | "execute";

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
 *   "責務": "フロー定義から内製部品を実際にワーカー起動して実行する入口",
 *   "処理": "manifest を登録、フローの部品束縛を解決、実行用invokerを作成、フロー実行を開始し、終了後にinvokerを停止する。失敗は例外にせず値で返す",
 *   "引数": { "flowJson": "フロー定義(FlowConfig)", "options": "manifest_paths(登録する部品)、run_id、host_options(ホスト設定)、on_event(イベント通知)" },
 *   "戻り値": "成功/失敗が終端状態に達した実行は { ok:true, snapshot }。登録・解決・計画・実行のいずれかが失敗なら { ok:false, stage, reason, diagnostics, snapshot? }。フロー自体が failed/stopped の場合も ok:false で snapshot を付ける",
 *   "副作用": "ワーカープロセスを起動する",
 *   "補足": "実行時入力の注入は未対応で、入力はフロー定義の inputs の値のみ。markRunUsage/releaseRun は呼ばない"
 * }
 */
export async function runFlow(
  flowJson: unknown,
  options: RunFlowOptions
): Promise<RunFlowResult> {
  const registry = new ComponentRegistry();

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

  const bindings = registry.resolveFlowBindings(flowJson);
  if (!bindings.ok) {
    return {
      ok: false,
      stage: "resolve",
      reason: bindings.diagnostics[0]?.message ?? "flow binding resolution failed",
      diagnostics: bindings.diagnostics
    };
  }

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
    await invoker.shutdown();
  }
}
