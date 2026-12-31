import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const pacingDir = fileURLToPath(
  new URL("../../../components/download-pacing", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/download-pacing-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "取得間隔の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/download-pacing-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "出力が {type, value} で包まれていても、中身の結果オブジェクトを取り出す",
 *   "処理": "value プロパティがあればその中身を、無ければ出力そのものを返す",
 *   "引数": "output: フロー出力の値（任意）",
 *   "戻り値": "結果オブジェクト（判定に使う値）"
 * }
 */
function unwrapOutput(output) {
  return output !== null && typeof output === "object" && "value" in output ? output.value : output;
}

test("取得間隔の最小フローが succeeded になり、期待される許可時刻と待ち時間を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [pacingDir],
    run_id: "download-pacing-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.pace?.status, "succeeded");
  assert.ok(result.snapshot.outputs.pacing, "取得間隔の結果が出力される");

  // 前回 1000000ms、最小間隔 5000ms、現在 1002000ms なので、許可時刻は 1005000ms、待ち時間は 3000ms になる
  const payload = unwrapOutput(result.snapshot.outputs.pacing);
  assert.equal(payload.ok, true, JSON.stringify(payload));
  assert.equal(payload.allowedAt, 1005000, "許可時刻は 前回要求時刻 + 最小間隔 になる");
  assert.equal(payload.waitMs, 3000, "待ち時間は 許可時刻 - 現在時刻 になる");
});
