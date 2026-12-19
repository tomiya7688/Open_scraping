import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeQuality } from "../quality-filter.mjs";

test("文字数の下限は境界を含む", () => {
  const r = judgeQuality({
    items: [
      { id: "short", text: "abc" },
      { id: "edge", text: "abcd" },
    ],
    rules: { minLength: 4 },
  });
  assert.deepEqual(r, { ok: true, kept: ["edge"], rejected: [{ id: "short", reason: "too_short" }] });
});

test("文字数の上限は境界を含む", () => {
  const r = judgeQuality({
    items: [
      { id: "edge", text: "abcd" },
      { id: "long", text: "abcde" },
    ],
    rules: { maxLength: 4 },
  });
  assert.deepEqual(r, { ok: true, kept: ["edge"], rejected: [{ id: "long", reason: "too_long" }] });
});

test("文字数はコードポイント単位で数える", () => {
  // サロゲートペアの絵文字 1 文字は length 2 だが、文字数としては 1
  const r = judgeQuality({ items: [{ id: "emoji", text: "😀" }], rules: { minLength: 1, maxLength: 1 } });
  assert.deepEqual(r, { ok: true, kept: ["emoji"], rejected: [] });
});

test("読めない文字の割合が下限未満なら unreadable", () => {
  const items = [
    { id: "clean", text: "あいうえお" },
    { id: "replaced", text: "あ\uFFFD\uFFFD\uFFFD" }, // 読取可能率 0.25
    { id: "control", text: "a\u0007\u0007\u0007" }, // 読取可能率 0.25
  ];
  const r = judgeQuality({ items, rules: { minReadableRatio: 0.8 } });
  assert.deepEqual(r, {
    ok: true,
    kept: ["clean"],
    rejected: [
      { id: "replaced", reason: "unreadable" },
      { id: "control", reason: "unreadable" },
    ],
  });
});

test("読取可能率の境界は下限と等しければ keep", () => {
  // 4 文字中 1 文字が U+FFFD → 割合 0.75
  const r = judgeQuality({ items: [{ id: "a", text: "ab\uFFFDc" }], rules: { minReadableRatio: 0.75 } });
  assert.deepEqual(r, { ok: true, kept: ["a"], rejected: [] });
});

test("改行・タブ・復帰は読めている文字として扱う", () => {
  const r = judgeQuality({ items: [{ id: "a", text: "a\tb\nc\rd" }], rules: { minReadableRatio: 1 } });
  assert.deepEqual(r, { ok: true, kept: ["a"], rejected: [] });
});

test("空文字の読取可能率は 1 とみなす", () => {
  const r = judgeQuality({ items: [{ id: "a", text: "" }], rules: { minReadableRatio: 1 } });
  assert.deepEqual(r, { ok: true, kept: ["a"], rejected: [] });
});

test("バイト数の下限と上限は境界を含む", () => {
  const items = [
    { id: "small", bytes: 99 },
    { id: "min", bytes: 100 },
    { id: "max", bytes: 200 },
    { id: "large", bytes: 201 },
  ];
  const r = judgeQuality({ items, rules: { minBytes: 100, maxBytes: 200 } });
  assert.deepEqual(r, {
    ok: true,
    kept: ["min", "max"],
    rejected: [
      { id: "small", reason: "too_small_bytes" },
      { id: "large", reason: "too_large_bytes" },
    ],
  });
});

test("bytes 項目は文字数の規則を使わない", () => {
  const r = judgeQuality({ items: [{ id: "b", bytes: 5 }], rules: { minLength: 10, minReadableRatio: 1 } });
  assert.deepEqual(r, { ok: true, kept: ["b"], rejected: [] });
});

test("rules 省略時は全項目を keep する", () => {
  const items = [{ id: "a", text: "" }, { id: "b", text: "\uFFFD" }, { id: "c", bytes: 0 }];
  assert.deepEqual(judgeQuality({ items }), { ok: true, kept: ["a", "b", "c"], rejected: [] });
  assert.deepEqual(judgeQuality({ items, rules: {} }), { ok: true, kept: ["a", "b", "c"], rejected: [] });
});

test("不正な rules は ok:false", () => {
  const items = [{ id: "a", text: "abc" }];
  const bad = [
    { minLength: -1 },
    { maxLength: 1.5 },
    { minLength: "3" },
    { minReadableRatio: 1.1 },
    { minReadableRatio: -0.1 },
    { minReadableRatio: NaN },
    { minBytes: -5 },
    { maxBytes: Infinity },
    { minLength: 5, maxLength: 3 },
    { minBytes: 10, maxBytes: 2 },
    null,
    "rules",
    [],
  ];
  for (const rules of bad) {
    const r = judgeQuality({ items, rules });
    assert.equal(r.ok, false, `rules=${JSON.stringify(rules)}`);
    assert.equal(typeof r.reason, "string");
  }
});

test("items が配列でなければ ok:false", () => {
  for (const items of [undefined, null, "abc", { length: 1 }, 3]) {
    const r = judgeQuality({ items, rules: {} });
    assert.deepEqual(r, { ok: false, reason: "items_not_array" });
  }
});

test("項目の不正は invalid_item として rejected に入り、他の項目は判定される", () => {
  const items = [
    null,
    "text",
    { text: "abc" }, // id が無い
    { id: "no-content" }, // text も bytes も無い
    { id: "bad-text", text: 123 },
    { id: "bad-bytes", bytes: -1 },
    { id: "bad-bytes2", bytes: "10" },
    { id: "ok", text: "abc" },
  ];
  const r = judgeQuality({ items, rules: { minLength: 1 } });
  assert.deepEqual(r, {
    ok: true,
    kept: ["ok"],
    rejected: [
      { id: null, reason: "invalid_item" },
      { id: null, reason: "invalid_item" },
      { id: null, reason: "invalid_item" },
      { id: "no-content", reason: "invalid_item" },
      { id: "bad-text", reason: "invalid_item" },
      { id: "bad-bytes", reason: "invalid_item" },
      { id: "bad-bytes2", reason: "invalid_item" },
    ],
  });
});

test("kept と rejected は入力順を保ち、元の項目を変更しない", () => {
  const items = [
    { id: 3, text: "abc" },
    { id: "x", text: "a" },
    { id: 1, text: "abcdef" },
  ];
  const snapshot = structuredClone(items);
  const r = judgeQuality({ items, rules: { minLength: 2, maxLength: 5 } });
  assert.deepEqual(r, {
    ok: true,
    kept: [3],
    rejected: [
      { id: "x", reason: "too_short" },
      { id: 1, reason: "too_long" },
    ],
  });
  assert.deepEqual(items, snapshot);
});
