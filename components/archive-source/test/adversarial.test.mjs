import assert from "node:assert/strict";
import test from "node:test";

import { buildWaybackUrl, selectClosestSnapshot } from "../archive-source.mjs";

// 目的: 非文字列の URL（null・数値・undefined・オブジェクト）を例外なく invalid_url とすること
test("非文字列の URL は例外なく invalid_url", () => {
  for (const value of [null, 123, undefined, {}]) {
    assert.deepEqual(buildWaybackUrl(value, "2020"), { ok: false, reason: "invalid_url" });
  }
});

// 目的: 解析できない URL と http・https 以外のスキームを、それぞれ invalid_url と unsupported_scheme で拒否すること
test("不正な URL と許可外スキームを拒否する", () => {
  assert.deepEqual(buildWaybackUrl("not a url", "2020"), { ok: false, reason: "invalid_url" });
  for (const url of ["javascript:alert(1)", "ftp://example.com/a", "file:///etc/passwd"]) {
    assert.deepEqual(buildWaybackUrl(url, "2020"), { ok: false, reason: "unsupported_scheme" }, url);
  }
});

// 目的: timestamp の不正（空・3桁・英字混じり・数値型・15桁）を invalid_timestamp で拒否し、4桁は通すこと
test("timestamp の不正値を invalid_timestamp で拒否する", () => {
  for (const ts of ["", "202", "2020a", 2020, "123456789012345"]) {
    assert.deepEqual(buildWaybackUrl("https://example.com/", ts), { ok: false, reason: "invalid_timestamp" }, String(ts));
  }
  assert.equal(buildWaybackUrl("https://example.com/", "2020").ok, true);
});

// 目的: 10万文字のパスを含む URL でも例外なく Wayback 形式に組み立てること
test("10万文字の URL でも Wayback 形式に組み立てる", () => {
  const result = buildWaybackUrl(`https://example.com/${"a".repeat(100_000)}`, "20200101");
  assert.equal(result.ok, true);
  assert.ok(result.url.startsWith("https://web.archive.org/web/20200101/https://example.com/aaaa"));
});

// 目的: 10万件の snapshot から目標時刻と完全一致する項目を選ぶこと
test("10万件の snapshot から完全一致を選ぶ", () => {
  const snapshots = Array.from({ length: 100_000 }, (_, i) => ({
    timestamp: "2000" + String(i).padStart(10, "0"),
    status: 200,
    url: `https://example.com/${i}`,
  }));
  const result = selectClosestSnapshot(snapshots, "20000000000050");
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.timestamp, "20000000000050");
});

// 目的: 不正な項目（null・数値・文字列・status 違い・timestamp 不正・url 非文字列）を候補から除き、残った有効な項目だけを選ぶこと
test("不正な snapshot 項目は除外され有効な項目を選ぶ", () => {
  const snapshots = [
    null, 42, "x",
    { timestamp: "2020", status: 301, url: "u" },
    { timestamp: "2021", status: "200", url: 5 },
    { timestamp: "123456789012345", status: 200, url: "u" },
    { timestamp: "2019", status: "200 ", url: "u" },
    { timestamp: "2018", status: "200", url: "u" },
  ];
  assert.deepEqual(selectClosestSnapshot(snapshots, "2020"), {
    ok: true,
    snapshot: { timestamp: "2018", status: "200", url: "u" },
  });
});

// 目的: 同じ距離の候補では古い方を選び、snapshots が非配列・空・目標時刻が不正の場合は理由コードで拒否すること
test("同距離は古い方を選び、入力の不正は理由コードで拒否する", () => {
  const tie = [
    { timestamp: "2021", status: 200, url: "b" },
    { timestamp: "2019", status: 200, url: "a" },
  ];
  assert.equal(selectClosestSnapshot(tie, "2020").snapshot.timestamp, "2019");
  assert.deepEqual(selectClosestSnapshot(null, "2020"), { ok: false, reason: "snapshots_not_array" });
  assert.deepEqual(selectClosestSnapshot(tie, "2020x"), { ok: false, reason: "invalid_timestamp" });
  assert.deepEqual(selectClosestSnapshot([], "2020"), { ok: false, reason: "no_candidate" });
});
