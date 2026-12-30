import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const unitDir = fileURLToPath(
  new URL("../../../components/unit-normalizer", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/unit-normalize-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "単位正規化の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/unit-normalize-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("単位正規化の最小フローが succeeded になり、元の値・数値・単位を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [unitDir],
    run_id: "unit-normalize-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.normalize?.status, "succeeded");
  assert.ok(result.snapshot.outputs.unit, "単位の結果が出力される");
  // 「12 万円」は 120000 円として出力される
  assert.ok(JSON.stringify(result.snapshot.outputs.unit).includes("120000"), "12 万円が 120000 に変換される");
});
