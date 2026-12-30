import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

import { buildWaybackUrl, selectClosestSnapshot } from "../archive-source.mjs";

// 部品ディレクトリの絶対パス（このファイルは components/archive-source/test/ にある）
const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 契約パッケージのビルド成果物（validateComponentManifest を使う）
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");

/*
{
  "責務": { "snap": "テスト用の snapshot を作る" },
  "引数": { "timestamp": "時刻文字列", "status": "HTTP ステータス（省略時 200）" },
  "戻り値": { "snapshot": "{ timestamp, status, url }" }
}
*/
function snap(timestamp, status = 200) {
  return { timestamp, status, url: "https://web.archive.org/web/" + timestamp + "/https://example.com/" };
}

test("Wayback 形式の URL を組み立てる", () => {
  const r = buildWaybackUrl("https://example.com/a?b=1", "20200101");
  assert.deepEqual(r, { ok: true, url: "https://web.archive.org/web/20200101/https://example.com/a?b=1" });
});

test("http の URL も許可する", () => {
  const r = buildWaybackUrl("http://example.com/", "2020");
  assert.equal(r.ok, true);
  assert.equal(r.url, "https://web.archive.org/web/2020/http://example.com/");
});

test("timestamp は数字 4〜14 桁だけ許可する", () => {
  for (const ok of ["2020", "202001", "20200101", "20200101123456"]) {
    assert.equal(buildWaybackUrl("https://example.com/", ok).ok, true, ok);
  }
  for (const bad of ["202", "202001011234567", "2020-01", "abcd", "", " 20200101", "2020010a"]) {
    assert.deepEqual(buildWaybackUrl("https://example.com/", bad), { ok: false, reason: "invalid_timestamp" }, bad);
  }
  assert.deepEqual(buildWaybackUrl("https://example.com/", 20200101), { ok: false, reason: "invalid_timestamp" });
});

test("http と https 以外のプロトコルは失敗する", () => {
  for (const u of ["ftp://example.com/", "javascript:alert(1)", "file:///etc/passwd"]) {
    assert.deepEqual(buildWaybackUrl(u, "2020"), { ok: false, reason: "unsupported_scheme" }, u);
  }
});

test("URL として解析できない入力は invalid_url になる", () => {
  assert.deepEqual(buildWaybackUrl("not a url", "2020"), { ok: false, reason: "invalid_url" });
  assert.deepEqual(buildWaybackUrl(null, "2020"), { ok: false, reason: "invalid_url" });
});

test("目標時刻に最も近い snapshot を選ぶ", () => {
  const r = selectClosestSnapshot(
    [snap("20190101"), snap("20200620"), snap("20210101")],
    "20200601"
  );
  assert.equal(r.ok, true);
  assert.equal(r.snapshot.timestamp, "20200620");
});

test("同距離なら古い方を選ぶ", () => {
  // 目標 20200105 から 20200101 と 20200109 はどちらも 4 日差
  const r = selectClosestSnapshot([snap("20200109"), snap("20200101")], "20200105");
  assert.equal(r.snapshot.timestamp, "20200101");
});

test("200 以外の status と空配列は候補から除外する", () => {
  const r = selectClosestSnapshot(
    [snap("20200101", 404), snap("20200110", 302), snap("20200301", 200)],
    "20200102"
  );
  assert.equal(r.snapshot.timestamp, "20200301");
});

test("候補が無ければ no_candidate で失敗する", () => {
  assert.deepEqual(selectClosestSnapshot([], "2020"), { ok: false, reason: "no_candidate" });
  assert.deepEqual(selectClosestSnapshot([snap("20200101", 500)], "2020"), { ok: false, reason: "no_candidate" });
});

test("不完全な桁は 0 埋めして比較する", () => {
  // 2020 は 20200000000000 として扱う。20191231 の方が 2021 年より近い
  const r = selectClosestSnapshot([snap("20210101"), snap("20191231")], "2020");
  assert.equal(r.snapshot.timestamp, "20191231");
});

test("不正な入力は例外にせず reason を返す", () => {
  assert.deepEqual(selectClosestSnapshot([snap("20200101")], "abc"), { ok: false, reason: "invalid_timestamp" });
  assert.deepEqual(selectClosestSnapshot("x", "2020"), { ok: false, reason: "snapshots_not_array" });
  assert.doesNotThrow(() => selectClosestSnapshot([null, 1, { timestamp: "x" }, snap("20200101")], "2020"));
  const r = selectClosestSnapshot([null, 1, { timestamp: "x", status: 200, url: "u" }, snap("20200101")], "2020");
  assert.equal(r.snapshot.timestamp, "20200101");
});

test("入力の配列と項目を変更しない", () => {
  const snapshots = [snap("20200109"), snap("20200101")];
  const copy = structuredClone(snapshots);
  selectClosestSnapshot(snapshots, "20200105");
  assert.deepEqual(snapshots, copy);
});

test("manifest が validateComponentManifest で ok になる", async () => {
  const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const result = validateComponentManifest(manifest);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics ?? result));
  assert.deepEqual(
    manifest.contracts[0].operations.map((op) => op.name),
    ["build_url", "select_snapshot"]
  );
  assert.match(manifest.contracts[0].id, /^open-scraping\.archive-source\/v1$/);
});
