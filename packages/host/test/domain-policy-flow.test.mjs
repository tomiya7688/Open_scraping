import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const domainPolicyDir = fileURLToPath(
  new URL("../../../components/domain-policy-filter", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/domain-policy-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "ドメインの許可・除外の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/domain-policy-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "ドメインの許可・除外フローが成功し、期待どおりの kept と rejected を出力することを確かめる",
 *   "処理": "フローを読み込み、runFlow を domain-policy-filter の manifest で実行する。ok、段の status、kept と rejected の内容を assert する",
 *   "引数": "なし（node:test の test 関数として実行される）",
 *   "戻り値": "なし（assert が失敗すると例外になる）"
 * }
 */
test("ドメインの許可・除外フローが succeeded になり、許可と除外の結果を出力する", async () => {
  const flow = await loadFlow();
  const result = await runFlow(flow, {
    manifest_paths: [domainPolicyDir],
    run_id: "domain-policy-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.filter?.status, "succeeded");
  // 入力の期待される結果：allow(example.com) に一致しサブドメインも通すものだけ kept、deny・不一致・解析不可は rejected
  assert.deepEqual(result.snapshot.outputs.kept, [
    "https://example.com/a",
    "https://www.example.com/b",
  ]);
  assert.deepEqual(result.snapshot.outputs.rejected, [
    { item: "https://blocked.example.com/c", reason: "denied" },
    { item: "https://other.test/d", reason: "not_allowed" },
    { item: "ftp://example.com/e", reason: "invalid_url" },
    { item: "https://badexample.com/f", reason: "not_allowed" },
  ]);
});
