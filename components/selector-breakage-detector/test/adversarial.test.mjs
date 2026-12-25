import assert from "node:assert/strict";
import test from "node:test";

import { detectSelectorBreakage } from "../selector-breakage-detector.mjs";

// 目的: classes が配列でない（文字列・オブジェクト）場合は invalid_input を返し、例外にならないこと
test("classes が配列でなければ invalid_input を返す", () => {
  for (const classes of ["price", { 0: "price" }, 42, true]) {
    const outcome = detectSelectorBreakage({
      fingerprints: [{ tag: "div", classes, path: [] }],
      candidates: []
    });
    assert.deepEqual(outcome, { ok: false, reason: "invalid_input" });
  }
});

// 目的: classes の要素が文字列でない場合は invalid_input を返すこと
test("classes の要素が文字列でなければ invalid_input を返す", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: ["ok", 3] }],
    candidates: []
  });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_input" });
});

// 目的: tag が無い・空・文字列でない要素は invalid_input になること
test("tag が不正な要素は invalid_input を返す", () => {
  for (const tag of [undefined, "", 5, null]) {
    const outcome = detectSelectorBreakage({
      fingerprints: [{ tag, classes: [], path: [] }],
      candidates: []
    });
    assert.deepEqual(outcome, { ok: false, reason: "invalid_input" });
  }
});

// 目的: 候補の件数が上限（10000件）を超えたら too_many_candidates を返し、処理しないこと
test("候補の件数が上限を超えると too_many_candidates を返す", () => {
  const candidates = new Array(10001).fill(null).map(() => ({ tag: "div", classes: [], path: [] }));
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: [], path: [] }],
    candidates
  });
  assert.deepEqual(outcome, { ok: false, reason: "too_many_candidates" });
});

// 目的: 候補の件数がちょうど上限（10000件）なら受け付けること
test("候補の件数がちょうど上限なら処理する", () => {
  const candidates = new Array(10000).fill(null).map(() => ({ tag: "span", classes: [], path: [] }));
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: [], path: [] }],
    candidates
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.results[0].status, "matched");
});

// 目的: 指紋の件数が上限（1000件）を超えたら too_many_fingerprints を返すこと
test("指紋の件数が上限を超えると too_many_fingerprints を返す", () => {
  const fingerprints = new Array(1001).fill(null).map(() => ({ tag: "div", classes: [], path: [] }));
  const outcome = detectSelectorBreakage({ fingerprints, candidates: [] });
  assert.deepEqual(outcome, { ok: false, reason: "too_many_fingerprints" });
});

// 目的: 引数の null と undefined は既定値として扱われ、例外にならないこと
test("null の引数は既定値として扱う", () => {
  assert.deepEqual(detectSelectorBreakage(null), { ok: true, results: [], broken: [] });
  assert.deepEqual(detectSelectorBreakage(undefined), { ok: true, results: [], broken: [] });
  assert.deepEqual(detectSelectorBreakage({ fingerprints: null, candidates: null }), {
    ok: true,
    results: [],
    broken: []
  });
  // threshold が null のときは既定の 0.6 として扱う（0.6 の一致は matched）
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: ["a"], path: ["body", "div"] }],
    candidates: [{ tag: "span", classes: ["a"], path: ["body", "div"] }],
    threshold: null
  });
  assert.equal(outcome.results[0].status, "matched");
});

// 目的: 候補が null のときは既定の空配列として扱い、全部 broken になること
test("candidates が null なら全部 broken になる", () => {
  const outcome = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: [], path: [] }],
    candidates: null
  });
  assert.deepEqual(outcome.broken, [0]);
});

// 目的: 配列・文字列・数値など、オブジェクトでない引数は invalid_input になること
test("オブジェクトでない引数は invalid_input を返す", () => {
  for (const input of ["text", 1, [], true]) {
    assert.deepEqual(detectSelectorBreakage(input), { ok: false, reason: "invalid_input" });
  }
});

// 目的: 閾値が 0〜1 の有限数でない場合は invalid_input になること
test("閾値が範囲外や非数なら invalid_input を返す", () => {
  for (const threshold of [-0.1, 1.1, NaN, Infinity, "0.5"]) {
    assert.deepEqual(detectSelectorBreakage({ fingerprints: [], candidates: [], threshold }), {
      ok: false,
      reason: "invalid_input"
    });
  }
});

// 目的: 疎な配列（穴あき）の要素は不正として扱い、例外にしないこと
test("疎な配列の穴は invalid_input として扱う", () => {
  const candidates = [, { tag: "div", classes: [], path: [] }];
  assert.deepEqual(detectSelectorBreakage({ fingerprints: [{ tag: "div" }], candidates }), {
    ok: false,
    reason: "invalid_input"
  });
});

// 目的: getter が例外を投げても呼び出し側へ例外を投げず、invalid_input を返すこと
test("getter が例外を投げても例外にならず invalid_input を返す", () => {
  const hostile = {
    get fingerprints() {
      throw new Error("boom");
    },
    candidates: []
  };
  assert.doesNotThrow(() => detectSelectorBreakage(hostile));
  assert.deepEqual(detectSelectorBreakage(hostile), { ok: false, reason: "invalid_input" });
});

// 目的: text_hash が文字列でない場合は invalid_input になり、類似度には影響しないこと
test("text_hash は文字列のみ許し、類似度には使わない", () => {
  const bad = detectSelectorBreakage({
    fingerprints: [{ tag: "div", text_hash: 12 }],
    candidates: []
  });
  assert.deepEqual(bad, { ok: false, reason: "invalid_input" });

  const ignored = detectSelectorBreakage({
    fingerprints: [{ tag: "div", classes: [], path: [], text_hash: "x" }],
    candidates: [{ tag: "div", classes: [], path: [], text_hash: "y" }]
  });
  assert.equal(ignored.results[0].score, 1);
});

// 目的: 入力オブジェクトの __proto__ という名前のキーで Object.prototype を汚染しないこと
test("__proto__ を含む入力で Object.prototype を汚染しない", () => {
  const input = JSON.parse('{"__proto__": {"polluted": true}, "fingerprints": [], "candidates": []}');
  assert.deepEqual(detectSelectorBreakage(input), { ok: true, results: [], broken: [] });
  assert.equal({}.polluted, undefined);
});
