import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const rdfaDir = fileURLToPath(
  new URL("../../../components/rdfa-extractor", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/rdfa-extractor-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "RDFa 抽出の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/rdfa-extractor-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("RDFa 抽出の最小フローが succeeded になり、sample.json の抽出結果を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [rdfaDir],
    run_id: "rdfa-extractor-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.extract?.status, "succeeded");
  assert.ok(result.snapshot.outputs.items, "RDFa の抽出結果が出力される");
  const serialized = JSON.stringify(result.snapshot.outputs.items);
  // sample.json の HTML からは「Ada Lovelace」と「https://example.com/ada」が抽出される
  assert.ok(serialized.includes("Ada Lovelace"), "name の値 Ada Lovelace が含まれる");
  assert.ok(serialized.includes("https://example.com/ada"), "url の値 https://example.com/ada が含まれる");
});
