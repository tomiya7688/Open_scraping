import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const matcherDir = fileURLToPath(
  new URL("../../../components/image-similarity-matcher", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/image-similarity-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "画像類似度マッチャーの最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/image-similarity-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("画像類似度の最小フローが succeeded になり、sample.json の結果どおり groups を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [matcherDir],
    run_id: "image-similarity-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.match?.status, "succeeded");
  // sample.json の入力では a と b のハッシュ差は 1 ビット（閾値 8 以下）、c は他と大きく離れる
  assert.deepEqual(result.snapshot.outputs.groups, [["a", "b"], ["c"]]);
});
