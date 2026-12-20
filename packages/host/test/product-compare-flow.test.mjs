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
const projectorDir = fileURLToPath(
  new URL("../../../components/record-projector", import.meta.url)
);
const bridgeDir = fileURLToPath(
  new URL("../../../components/flow-item-bridge", import.meta.url)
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

test("商品比較フローの直列接続が resolve・plan・execute の全段で succeeded になる", async () => {
  const flow = await loadFlow();
  assert.equal(flow.example_only, undefined, "実部品の例は example_only にしない");
  const result = await runFlow(flow, {
    manifest_paths: [dedupeDir, qualityDir, projectorDir, bridgeDir],
    run_id: "product-compare-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  for (const id of ["detect", "kept_ids", "to_records", "project", "to_quality", "judge"]) {
    assert.equal(result.snapshot.nodes[id]?.status, "succeeded", id);
  }
  assert.ok(result.snapshot.outputs.deduped, "重複除外の結果が出力される");
  // p2 は p1 と同一なので重複として除かれ、p1 と p3 だけが kept になる
  assert.deepEqual(result.snapshot.outputs.quality, ["p1", "p3"]);
});
