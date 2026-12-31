import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const plannerDir = fileURLToPath(
  new URL("../../../components/search-planner", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/search-planner-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "検索計画（均等配分）の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/search-planner-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

test("検索計画の最小フローが succeeded になり、件数を検索先へ均等配分する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [plannerDir],
    run_id: "search-planner-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.plan?.status, "succeeded");
  // 総件数 10 を 3 つの検索先へ配る。余り1件は入力順の先頭に入るため 4・3・3 になる
  assert.deepEqual(result.snapshot.outputs.allocations, [
    { source: "site-a", count: 4 },
    { source: "site-b", count: 3 },
    { source: "site-c", count: 3 },
  ]);
  const total = result.snapshot.outputs.allocations.reduce((sum, a) => sum + a.count, 0);
  assert.equal(total, 10, "配分の合計は総件数と一致する");
});
