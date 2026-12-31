import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const combinerDir = fileURLToPath(
  new URL("../../../components/selection-combiner", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/selection-combiner-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "選別の組み合わせの最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/selection-combiner-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("選別の組み合わせの最小フローが succeeded になり、入力どおりに kept / rejected / review へ振り分ける", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [combinerDir],
    run_id: "selection-combiner-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.combine?.status, "succeeded");
  // 入力: a は全て keep、b は reject を含む、c は review を含む（mode は all）
  const selection = result.snapshot.outputs.selection;
  assert.ok(selection, "組み合わせの結果が出力される");
  assert.equal(selection.ok, true);
  assert.deepEqual(selection.kept, ["a"]);
  assert.deepEqual(selection.rejected, ["b"]);
  assert.deepEqual(selection.review, ["c"]);
});
