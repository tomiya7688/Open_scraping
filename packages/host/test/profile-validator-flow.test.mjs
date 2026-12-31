import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const validatorDir = fileURLToPath(
  new URL("../../../components/profile-validator", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/profile-validator-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "プロファイル検証の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/profile-validator-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "プロファイル検証フローを1回実行し、succeeded と期待される検証結果を確かめる",
 *   "処理": "フロー例を読み込み、manifest_paths に components/profile-validator を渡して runFlow を実行する。段の状態と出力の4項目を assert する",
 *   "引数": "なし（テストランナーから呼ばれる）",
 *   "戻り値": "なし（assert が失敗すれば例外になる）"
 * }
 */
test("プロファイル検証の最小フローが succeeded になり、期待される検証結果を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [validatorDir],
    run_id: "profile-validator-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.check?.status, "succeeded");
  // 入力: alpha は重複、mystery は未知の部品、beta の fly は未知の operation
  assert.equal(result.snapshot.outputs.valid, false);
  assert.deepEqual(result.snapshot.outputs.unknown_component_ids, ["mystery"]);
  assert.deepEqual(result.snapshot.outputs.unknown_operations, [{ component_id: "beta", operation: "fly" }]);
  assert.deepEqual(result.snapshot.outputs.duplicate_component_ids, ["alpha"]);
});
