import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { mergeSearchResults } from "../meta-search-merger.mjs";

const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");
const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);

// テスト用の結果項目を作る
const r = (rank, url, title = "t", snippet = "s") => ({ rank, title, url, snippet });

test("RRF の既定 k=60 でスコアを計算する", () => {
  const out = mergeSearchResults([[r(1, "https://a.example/")]]);
  assert.equal(out.ok, true);
  assert.equal(out.merged.length, 1);
  assert.ok(Math.abs(out.merged[0].score - 1 / 61) < 1e-12);
});

test("k を指定すると変わる", () => {
  const out = mergeSearchResults([[r(1, "https://a.example/")]], { k: 10 });
  assert.ok(Math.abs(out.merged[0].score - 1 / 11) < 1e-12);
});

test("複数エンジンに出た URL はスコアが加算され、sources に両方入る", () => {
  const out = mergeSearchResults([
    [r(1, "https://a.example/x"), r(2, "https://b.example/y")],
    [r(2, "https://b.example/y"), r(1, "https://c.example/z")]
  ]);
  assert.equal(out.merged.length, 3);
  assert.equal(out.merged[0].url, "https://b.example/y");
  assert.deepEqual(out.merged[0].sources, [0, 1]);
  assert.ok(Math.abs(out.merged[0].score - (1 / 62 + 1 / 62)) < 1e-12);
  assert.deepEqual(out.merged[1].sources, [0]);
});

test("score の降順、同点は URL の辞書順", () => {
  const out = mergeSearchResults([[r(1, "https://z.example/"), r(1, "https://a.example/")]]);
  assert.deepEqual(out.merged.map((m) => m.url), ["https://a.example/", "https://z.example/"]);
});

test("スキームの違いは同一 URL とみなし、1 件にまとめる", () => {
  const out = mergeSearchResults([[r(1, "http://a.example/p")], [r(1, "https://a.example/p")]]);
  assert.equal(out.merged.length, 1);
  assert.deepEqual(out.merged[0].sources, [0, 1]);
});

test("末尾スラッシュとフラグメントは無視する", () => {
  const out = mergeSearchResults([[r(1, "https://a.example/p/")], [r(3, "https://a.example/p#sec")]]);
  assert.equal(out.merged.length, 1);
  assert.deepEqual(out.merged[0].sources, [0, 1]);
});

test("クエリの違いは別 URL として扱う", () => {
  const out = mergeSearchResults([[r(1, "https://a.example/p?q=1"), r(2, "https://a.example/p?q=2")]]);
  assert.equal(out.merged.length, 2);
});

test("同じリスト内の重複は最良の順位だけを使う", () => {
  const out = mergeSearchResults([[r(5, "https://a.example/"), r(1, "https://a.example/")]]);
  assert.equal(out.merged.length, 1);
  assert.ok(Math.abs(out.merged[0].score - 1 / 61) < 1e-12);
});

test("http と https 以外や URL でない項目は読み飛ばす", () => {
  const out = mergeSearchResults([[
    r(1, "ftp://a.example/"), r(2, "not a url"), null, { rank: 3, title: "x" }, r(4, "https://ok.example/")
  ]]);
  assert.equal(out.ok, true);
  assert.deepEqual(out.merged.map((m) => m.url), ["https://ok.example/"]);
  assert.equal(out.skipped, 4);
});

test("rank が無効なら位置を順位にする", () => {
  const out = mergeSearchResults([[{ url: "https://a.example/" }, { url: "https://b.example/" }]]);
  assert.ok(Math.abs(out.merged[0].score - 1 / 61) < 1e-12);
  assert.equal(out.merged[1].url, "https://b.example/");
});

test("空の lists は成功で空配列", () => {
  assert.deepEqual(mergeSearchResults([]), { ok: true, merged: [], skipped: 0 });
  assert.deepEqual(mergeSearchResults([[]]).merged, []);
});

test("lists が配列でなければ失敗", () => {
  assert.deepEqual(mergeSearchResults(null), { ok: false, reason: "lists_not_array" });
  assert.deepEqual(mergeSearchResults("x"), { ok: false, reason: "lists_not_array" });
});

test("リストの要素が配列でなければ失敗", () => {
  assert.deepEqual(mergeSearchResults([[], "x"]), { ok: false, reason: "list_not_array" });
});

test("k が正の有限数でなければ失敗", () => {
  for (const k of [0, -1, "10", NaN, Infinity, null]) {
    assert.deepEqual(mergeSearchResults([], { k }), { ok: false, reason: "invalid_k" }, String(k));
  }
});

test("入力 lists を変更しない", () => {
  const lists = [[r(1, "https://a.example/")]];
  const copy = JSON.stringify(lists);
  mergeSearchResults(lists);
  assert.equal(JSON.stringify(lists), copy);
});

test("manifest は validateComponentManifest で ok、operation は merge_results", () => {
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const check = validateComponentManifest(manifest);
  assert.equal(check.ok, true, JSON.stringify(check));
  assert.equal(manifest.contracts[0].operations[0].name, "merge_results");
});
