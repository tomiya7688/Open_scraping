import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const dedupeDir = fileURLToPath(
  new URL("../../../components/exact-duplicate-filter", import.meta.url)
);
const qualityDir = fileURLToPath(
  new URL("../../../components/quality-filter", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/product-compare-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "商品比較フローの例を JSON から読み込む",
 *   "処理": "docs/examples/product-compare-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("商品比較フローの2段（重複除外・品質確認）が実際に succeeded になる", async () => {
  const flow = await loadFlow();
  assert.equal(flow.example_only, undefined, "実部品の例は example_only にしない");
  const result = await runFlow(flow, {
    manifest_paths: [dedupeDir, qualityDir],
    run_id: "product-compare-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.detect?.status, "succeeded");
  assert.equal(result.snapshot.nodes.judge?.status, "succeeded");
  assert.ok(result.snapshot.outputs.deduped, "重複除外の結果が出力される");
  assert.ok(result.snapshot.outputs.quality, "品質確認の kept が出力される");
});
