import assert from "node:assert/strict";
import test from "node:test";

import { judgeQuality } from "../quality-filter.mjs";

// 目的: 引数が無い、または items が配列でない（null・文字列・配列風オブジェクト・数値）時は items_not_array になること
test("items が配列でなければ items_not_array", () => {
  assert.deepEqual(judgeQuality(), { ok: false, reason: "items_not_array" });
  for (const items of [null, "abc", { length: 1, 0: { id: 1, text: "a" } }, 42]) {
    assert.deepEqual(judgeQuality({ items }), { ok: false, reason: "items_not_array" });
  }
});

// 目的: 引数オブジェクト自体が null の時も例外を投げず、ok:false を返すこと
test("引数が null でも例外なく ok:false", () => {
  const r = judgeQuality(null);
  assert.equal(r.ok, false);
});

// 目的: rules が不正（null・配列・負の数・小数・NaN・文字列の比率）なら、該当する理由を返すこと
test("rules の値が不正なら該当する理由を返す", () => {
  const items = [{ id: 1, text: "a" }];
  const cases = [
    [null, "rules_not_object"],
    [[], "rules_not_object"],
    [{ minLength: -1 }, "invalid_rule:minLength"],
    [{ maxLength: 1.5 }, "invalid_rule:maxLength"],
    [{ minBytes: "3" }, "invalid_rule:minBytes"],
    [{ minReadableRatio: 1.5 }, "invalid_rule:minReadableRatio"],
    [{ minReadableRatio: NaN }, "invalid_rule:minReadableRatio"],
    [{ minReadableRatio: "0.5" }, "invalid_rule:minReadableRatio"],
  ];
  for (const [rules, reason] of cases) {
    assert.deepEqual(judgeQuality({ items, rules }), { ok: false, reason }, String(reason));
  }
});

// 目的: 下限が上限を超える範囲（文字数・バイト数）は、それぞれ範囲エラーになること
test("下限が上限を超える範囲は拒否される", () => {
  assert.deepEqual(judgeQuality({ items: [], rules: { minLength: 10, maxLength: 5 } }), {
    ok: false,
    reason: "invalid_rule:length_range",
  });
  assert.deepEqual(judgeQuality({ items: [], rules: { minBytes: 9, maxBytes: 1 } }), {
    ok: false,
    reason: "invalid_rule:bytes_range",
  });
});

// 目的: 10万文字の本文と読取不能文字の列を、文字数の境界と読取可否の割合どおりに判定すること
test("10万文字の text は境界どおりに判定される", () => {
  const big = "a".repeat(100_000);
  const garbage = "\uFFFD".repeat(100_000);
  const r = judgeQuality({
    items: [
      { id: "big", text: big },
      { id: "garbage", text: garbage },
    ],
    rules: { maxLength: 100_000, minReadableRatio: 0.5 },
  });
  assert.deepEqual(r, { ok: true, kept: ["big"], rejected: [{ id: "garbage", reason: "unreadable" }] });
  const tooLong = judgeQuality({ items: [{ id: "big", text: big }], rules: { maxLength: 99_999 } });
  assert.deepEqual(tooLong.rejected, [{ id: "big", reason: "too_long" }]);
});

// 目的: 項目の形が不正（null・数値・id 無し・id が null・bytes が無限大・負・text が数値）は全て invalid_item になること
test("項目の形が不正なら invalid_item で拒否される", () => {
  const items = [
    null,
    42,
    { id: null, text: "a" },
    { id: "x" },
    { id: 1, bytes: Infinity },
    { id: 2, bytes: -1 },
    { id: 3, text: 5 },
  ];
  const r = judgeQuality({ items });
  assert.equal(r.ok, true);
  assert.deepEqual(r.kept, []);
  assert.ok(r.rejected.every((x) => x.reason === "invalid_item"));
  assert.deepEqual(
    r.rejected.map((x) => x.id),
    [null, null, null, "x", 1, 2, 3],
  );
});

// 目的: 境界値（最小長 0 の空文字、タブ・改行・復帰のみの文字列、制御文字、バイト数 0）が仕様どおり判定されること
test("境界値の text と bytes は仕様どおり判定される", () => {
  const items = [
    { id: "empty", text: "" },
    { id: "ws", text: "\t\n\r" },
    { id: "ctrl", text: "a\u0001" },
  ];
  const r = judgeQuality({ items, rules: { minLength: 0, minReadableRatio: 1 } });
  assert.deepEqual(r.kept, ["empty", "ws"]);
  assert.deepEqual(r.rejected, [{ id: "ctrl", reason: "unreadable" }]);
  assert.deepEqual(judgeQuality({ items: [{ id: "e", text: "" }], rules: { minLength: 1 } }).rejected, [
    { id: "e", reason: "too_short" },
  ]);
  assert.deepEqual(judgeQuality({ items: [{ id: "b", bytes: 0 }], rules: { minBytes: 1 } }).rejected, [
    { id: "b", reason: "too_small_bytes" },
  ]);
});

// 目的: 穴あきの配列は項目単位の invalid_item として扱い、空の items は空の結果を返すこと
test("疎な配列と空の items を例外なく扱う", () => {
  assert.deepEqual(judgeQuality({ items: new Array(2) }), {
    ok: true,
    kept: [],
    rejected: [
      { id: null, reason: "invalid_item" },
      { id: null, reason: "invalid_item" },
    ],
  });
  assert.deepEqual(judgeQuality({ items: [] }), { ok: true, kept: [], rejected: [] });
});
