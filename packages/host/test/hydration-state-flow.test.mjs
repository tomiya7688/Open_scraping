import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const hydrationDir = fileURLToPath(
  new URL("../../../components/hydration-state-extractor", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/hydration-state-flow.json", import.meta.url)
);
const samplePath = fileURLToPath(
  new URL("../../../components/hydration-state-extractor/sample.json", import.meta.url)
);

/**
 * {
 *   "責務": "hydration 状態抽出の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/hydration-state-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "部品の sample.json を読み、期待値付きのサンプルを返す",
 *   "処理": "components/hydration-state-extractor/sample.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "{ html: string, expected: { ok, states, errors } }"
 * }
 */
async function loadSample() {
  return JSON.parse(await readFile(samplePath, "utf8"));
}

test("hydration 状態抽出のフローが succeeded になり、sample.json の抽出結果を出力する", async () => {
  const flow = await loadFlow();
  const sample = await loadSample();
  // フローの入力 HTML は sample.json の html と一致している必要がある
  assert.equal(flow.inputs.html.value, sample.html, "フローの入力が sample.json の html と一致する");

  const result = await runFlow(flow, {
    manifest_paths: [hydrationDir],
    run_id: "hydration-state-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.extract?.status, "succeeded");
  // states は sample.json の expected.states（__NEXT_DATA__ と window 代入の2件）と一致する
  assert.deepEqual(result.snapshot.outputs.states, sample.expected.states);
  assert.deepEqual(result.snapshot.outputs.errors, sample.expected.errors);
});
