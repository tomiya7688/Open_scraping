import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runFlow } from "../dist/index.js";

const siteSearchDir = fileURLToPath(
  new URL("../../../components/site-search-url-builder", import.meta.url)
);
const flowPath = fileURLToPath(
  new URL("../../../docs/examples/site-search-flow.json", import.meta.url)
);
const samplePath = fileURLToPath(
  new URL("../../../components/site-search-url-builder/sample.json", import.meta.url)
);

/**
 * {
 *   "責務": "サイト内検索の最小フロー例を JSON から読み込む",
 *   "処理": "docs/examples/site-search-flow.json を読み、パースして返す",
 *   "引数": "なし",
 *   "戻り値": "FlowConfig 相当のオブジェクト"
 * }
 */
async function loadFlow() {
  return JSON.parse(await readFile(flowPath, "utf8"));
}

/**
 * {
 *   "責務": "sample.json から、フロー入力と期待する検索URLを取り出す",
 *   "処理": "components/site-search-url-builder/sample.json を読み、inputs と期待URL（組立て結果）を返す",
 *   "引数": "なし",
 *   "戻り値": "{ inputs: 組立て入力, expectedUrl: 期待する検索URL }"
 * }
 */
async function loadSample() {
  const sample = JSON.parse(await readFile(samplePath, "utf8"));
  const { baseUrl, queryParam, query, page } = sample.inputs;
  // sample.json の入力から、期待する検索URLを URLSearchParams の規則で組み立てる
  const url = new URL(baseUrl);
  url.searchParams.set(queryParam, query);
  url.searchParams.set("page", String(page));
  return { inputs: sample.inputs, expectedUrl: url.toString() };
}

test("サイト内検索の最小フローが succeeded になり、sample の検索URLを出力する", async () => {
  const flow = await loadFlow();
  const { expectedUrl } = await loadSample();
  const result = await runFlow(flow, {
    manifest_paths: [siteSearchDir],
    run_id: "site-search-flow-ok",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.snapshot.status, "succeeded");
  assert.equal(result.snapshot.nodes.build?.status, "succeeded");
  assert.ok(result.snapshot.outputs.search_url, "検索URLの結果が出力される");
  // 出力の url が sample.json の入力から組み立てた期待URLと一致する
  assert.equal(result.snapshot.outputs.search_url.url, expectedUrl);
});
