import assert from "node:assert/strict";
import test from "node:test";

import { matchWrapperFingerprint } from "../wrapper-fingerprint-matcher.mjs";

/*
{
  "責務": "テスト用の有効な指紋と候補の入力を作る",
  "処理": "tag div、id price の指紋1件と、同じ要素の候補1件を含む入力を返す",
  "引数": "なし",
  "戻り値": "matchWrapperFingerprint に渡せる入力オブジェクト"
}
*/
function validInput() {
  return {
    fingerprints: [{ tag: "div", id: "price" }],
    candidates: [{ tag: "div", id: "price" }],
  };
}

// 目的: 入力自体が非オブジェクト（null・数値・文字列・配列・未定義）の時、invalid_input で失敗すること
test("非オブジェクトの入力は invalid_input になる", () => {
  for (const input of [null, undefined, 42, "text", [], true]) {
    assert.deepEqual(matchWrapperFingerprint(input), { ok: false, reason: "invalid_input" }, String(input));
  }
});

// 目的: fingerprints と candidates が配列でない時、invalid_input で失敗すること
test("fingerprints と candidates が配列でなければ invalid_input になる", () => {
  for (const value of [null, "div", 1, {}]) {
    const a = { ...validInput(), fingerprints: value };
    const b = { ...validInput(), candidates: value };
    assert.equal(matchWrapperFingerprint(a).reason, "invalid_input", `fingerprints=${String(value)}`);
    assert.equal(matchWrapperFingerprint(b).reason, "invalid_input", `candidates=${String(value)}`);
  }
});

// 目的: tag が文字列でない要素（数値・配列・オブジェクト）は、指紋側でも候補側でも invalid_input になること
test("tag が文字列でない要素は invalid_input になる", () => {
  for (const tag of [123, ["div"], { name: "div" }, null]) {
    const fp = matchWrapperFingerprint({ fingerprints: [{ tag }], candidates: [{ tag: "div" }] });
    const cand = matchWrapperFingerprint({ fingerprints: [{ tag: "div" }], candidates: [{ tag }] });
    assert.equal(fp.reason, "invalid_input", `fingerprint tag=${String(tag)}`);
    assert.equal(cand.reason, "invalid_input", `candidate tag=${String(tag)}`);
  }
});

// 目的: minScore が 0〜1 の有限な数でない（NaN・文字列・範囲外・null）時、invalid_input になること
test("minScore が不正なら invalid_input になる", () => {
  for (const minScore of [NaN, "0.5", 2, -1, null, Infinity]) {
    const result = matchWrapperFingerprint({ ...validInput(), minScore });
    assert.equal(result.reason, "invalid_input", `minScore=${String(minScore)}`);
  }
});

// 目的: 10万文字の tag と text を持つ候補で例外が出ず、一致しないものとして失敗すること
test("10万文字の tag と text でも例外なく no_match になる", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [{ tag: "div", id: "price", text: "価格" }],
    candidates: [{ tag: "x".repeat(100_000), id: "other", text: "y".repeat(100_000) }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no_match");
});

// 目的: 循環参照を属性や classes に入れた要素が、型の検査で invalid_input になること（無限再帰で落ちないこと）
test("循環参照を含む attrs と classes は invalid_input になる", () => {
  const attrs = {};
  attrs.self = attrs;
  const classes = [];
  classes.push(classes);
  assert.equal(
    matchWrapperFingerprint({ fingerprints: [{ tag: "div", attrs }], candidates: [{ tag: "div" }] }).reason,
    "invalid_input",
  );
  assert.equal(
    matchWrapperFingerprint({ fingerprints: [{ tag: "div" }], candidates: [{ tag: "div", classes }] }).reason,
    "invalid_input",
  );
});

// 目的: JSON 由来の __proto__ という鍵が、入力の minScore や要素の tag を書き換えないこと
test("__proto__ の鍵は入力と要素の値を書き換えない", () => {
  const input = JSON.parse(
    '{"fingerprints":[{"tag":"div"}],"candidates":[{"tag":"div","__proto__":{"tag":"span"}}],"__proto__":{"minScore":2}}',
  );
  const result = matchWrapperFingerprint(input);
  assert.equal(result.ok, true);
  assert.equal(result.best.index, 0);
  assert.equal({}.minScore, undefined);
  assert.equal({}.tag, undefined);
});

// 目的: 空の入力（空オブジェクト・空の指紋・候補が空）が、それぞれ正しい理由で失敗すること
test("空の入力は invalid_input か no_candidates で失敗する", () => {
  assert.deepEqual(matchWrapperFingerprint({}), { ok: false, reason: "invalid_input" });
  assert.deepEqual(
    matchWrapperFingerprint({ fingerprints: [], candidates: [] }),
    { ok: false, reason: "invalid_input" },
  );
  assert.deepEqual(
    matchWrapperFingerprint({ fingerprints: [{ tag: "div" }], candidates: [] }),
    { ok: false, reason: "no_candidates" },
  );
});
