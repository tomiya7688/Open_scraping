import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const writerDir = fileURLToPath(
  new URL("../../../components/output-writer", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/output-writer-flow.json", import.meta.url)
);

/**
 * {
 *   "責務": "出力ライターの最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/output-writer-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "出力ライターの部品マニフェストが読めることを確かめる",
 *   "処理": "components/output-writer/manifest.json を読み、render 操作を持つことを確認できる形で返す",
 *   "引数": "なし",
 *   "戻り値": "マニフェストのオブジェクト"
 * }
 */
async function loadManifest() {
  return JSON.parse(await readFile(`${writerDir}/manifest.json`, "utf8"));
}

test("出力ライターの最小フローが succeeded になり、CSV 文字列を出力する", async () => {
  const flow = await loadFlow();
  const manifest = await loadManifest();
  assert.equal(manifest.contracts[0].operations[0].name, "render");

  const result = await runFlow(flow, {
    manifest_paths: [writerDir],
    run_id: "output-writer-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.render?.status, "succeeded");

  // 入力の2件は、ヘッダー行を含めて3行の CSV になる（RFC 4180 の CRLF 区切り）
  const text = result.snapshot.outputs.output?.text;
  assert.equal(typeof text, "string", "出力に text が入る");
  assert.equal(
    text,
    "value,source\r\n商品A,https://example.com/a\r\n商品B,https://example.com/b\r\n",
    "形式と件数が入力どおりの CSV になる"
  );
  assert.equal(text.split("\r\n").length - 1, 3, "ヘッダーと2件の計3行になる");
});
