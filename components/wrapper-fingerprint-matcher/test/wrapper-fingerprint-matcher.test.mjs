import { test } from "node:test";
import assert from "node:assert/strict";
import { matchWrapperFingerprint } from "../wrapper-fingerprint-matcher.mjs";

// 試験用の基準となる指紋と要素
const baseFingerprint = {
  tag: "div",
  id: "price",
  classes: ["a", "b"],
  attrs: { "data-x": "1" },
  text: "Price 100",
  path: ["html", "body", "main", "div"],
};

const baseElement = {
  tag: "div",
  id: "price",
  classes: ["a", "b"],
  attrs: { "data-x": "1" },
  text: "Price 100",
  path: ["html", "body", "main", "div"],
};

test("完全一致の候補は類似度1で選ばれる", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [baseFingerprint],
    candidates: [{ ...baseElement, tag: "span" }, baseElement],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.best, { index: 1, score: 1 });
  assert.deepEqual(result.scores, [
    { index: 0, score: 0.7 },
    { index: 1, score: 1 },
  ]);
});

test("id だけ変化した候補は類似度0.8で一致する", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [baseFingerprint],
    candidates: [{ ...baseElement, id: "price-v2" }],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.best, { index: 0, score: 0.8 });
});

test("全項目が変化した候補は no_match になり最良候補を返す", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [baseFingerprint],
    candidates: [
      { tag: "span", id: "x", classes: ["z"], attrs: {}, text: "other", path: ["p"] },
    ],
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "no_match",
    best: { index: 0, score: 0 },
    scores: [{ index: 0, score: 0 }],
  });
});

test("候補が空なら no_candidates を返す", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [baseFingerprint],
    candidates: [],
  });
  assert.deepEqual(result, { ok: false, reason: "no_candidates" });
});

test("不正な入力は例外にせず invalid_input を返す", () => {
  const invalidInputs = [
    null,
    "not object",
    { fingerprints: "x", candidates: [] },
    { fingerprints: [], candidates: [baseElement] },
    { fingerprints: [{ tag: 1 }], candidates: [baseElement] },
    { fingerprints: [baseFingerprint], candidates: "x" },
    { fingerprints: [baseFingerprint], candidates: [{ id: "no-tag" }] },
    { fingerprints: [baseFingerprint], candidates: [baseElement], minScore: 1.5 },
    { fingerprints: [baseFingerprint], candidates: [baseElement], minScore: -0.1 },
    { fingerprints: [baseFingerprint], candidates: [baseElement], minScore: "0.5" },
  ];
  for (const input of invalidInputs) {
    assert.deepEqual(matchWrapperFingerprint(input), { ok: false, reason: "invalid_input" });
  }
});

test("minScore の境界は以上で判定する", () => {
  const input = {
    fingerprints: [baseFingerprint],
    candidates: [{ ...baseElement, id: "price-v2" }],
  };
  // 類似度は 0.8 なので、0.8 は一致し、0.81 は不一致になる
  assert.equal(matchWrapperFingerprint({ ...input, minScore: 0.8 }).ok, true);
  const strict = matchWrapperFingerprint({ ...input, minScore: 0.81 });
  assert.equal(strict.ok, false);
  assert.equal(strict.reason, "no_match");
  // 既定値は 0.6 で、0.8 は一致する
  assert.equal(matchWrapperFingerprint(input).ok, true);
});

test("text は大文字小文字・空白・全角半角の違いを正規化して一致させる", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [{ tag: "p", text: "Price 100" }],
    candidates: [{ tag: "p", text: "  ＰＲＩＣＥ\t 100  " }],
  });
  assert.deepEqual(result.best, { index: 0, score: 1 });
});

test("text は正規化後に包含関係なら一致とみなす", () => {
  const included = matchWrapperFingerprint({
    fingerprints: [{ tag: "p", text: "Price 100" }],
    candidates: [{ tag: "p", text: "Price 100 yen" }],
  });
  assert.deepEqual(included.best, { index: 0, score: 1 });

  const different = matchWrapperFingerprint({
    fingerprints: [{ tag: "p", text: "Price 100" }],
    candidates: [{ tag: "p", text: "Other" }],
  });
  // tag 0.3 のみ一致し、text 0.1 は不一致なので 0.3 / 0.4 = 0.75
  assert.deepEqual(different.best, { index: 0, score: 0.75 });
});

test("指紋に無い項目は重みに入れず、割合で正規化する", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [{ tag: "a" }],
    candidates: [{ tag: "a", id: "x", classes: ["y"], text: "z" }],
  });
  assert.deepEqual(result.best, { index: 0, score: 1 });
});

test("複数の指紋のうち最も高い類似度を候補の類似度とする", () => {
  const result = matchWrapperFingerprint({
    fingerprints: [
      { tag: "section" },
      { tag: "div", id: "price" },
    ],
    candidates: [{ tag: "div", id: "other" }, { tag: "div", id: "price" }],
  });
  // 候補0は2つ目の指紋で 0.3 / 0.5 = 0.6、候補1は完全一致の 1
  assert.deepEqual(result.scores, [
    { index: 0, score: 0.6 },
    { index: 1, score: 1 },
  ]);
  assert.deepEqual(result.best, { index: 1, score: 1 });
});
