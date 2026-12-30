import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const classifierDir = fileURLToPath(
  new URL("../../../components/boilerplate-block-classifier", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/boilerplate-block-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "定型文分類の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/boilerplate-block-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("定型文分類の最小フローが succeeded になり、sample.json の分類結果を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [classifierDir],
    run_id: "boilerplate-block-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.classify?.status, "succeeded");

  // sample.json の 4 ブロックは、順に 定型文（リンク密度）・本文（MAIN_TAG）・定型文（リンク密度）・定型文（タグ）になる
  const labels = result.snapshot.outputs.labels;
  assert.ok(labels, "分類結果 labels が出力される");
  assert.deepEqual(
    labels.map((c) => c.label),
    ["boilerplate", "main", "boilerplate", "boilerplate"]
  );
  assert.deepEqual(
    labels.map((c) => c.reason),
    ["LINK_DENSITY_HIGH", "MAIN_TAG", "LINK_DENSITY_HIGH", "BOILERPLATE_TAG"]
  );
});
