import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const detectorDir = fileURLToPath(
  new URL("../../../components/selector-breakage-detector", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/selector-breakage-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "セレクタ破損検知の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/selector-breakage-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("セレクタ破損検知の最小フローが succeeded になり、sample.json の判定結果を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [detectorDir],
    run_id: "selector-breakage-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.detect?.status, "succeeded");
  assert.ok(result.snapshot.outputs.breakage, "判定結果が出力される");
  const output = JSON.stringify(result.snapshot.outputs.breakage);
  // 1件目の指紋は候補 0 に一致（score 0.85・matched）、2件目は一致する候補が無く broken になる
  assert.ok(output.includes('"candidate_index":0'), "1件目の指紋が候補 0 に一致する");
  assert.ok(output.includes('"score":0.85'), "1件目の類似度が 0.85 になる");
  assert.ok(output.includes('"broken":[1]'), "2件目の指紋だけが broken になる");
});
