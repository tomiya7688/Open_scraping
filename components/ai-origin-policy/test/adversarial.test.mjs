import assert from "node:assert/strict";
import test from "node:test";

import { applyAiOriginPolicy } from "../ai-origin-policy.mjs";

// 目的: null の入力で例外を投げず、unknown_mode の失敗結果を返すこと
test("applyAiOriginPolicy(null) は例外なく失敗結果を返す", () => {
  assert.deepEqual(applyAiOriginPolicy(null), { ok: false, reason: "unknown_mode" });
});

// 目的: 未知のモードと不正な items（null要素・配列要素・非配列）を、例外なく拒否すること
test("不正な mode と items を例外なく拒否する", () => {
  for (const mode of [undefined, "EXCLUDE", ""]) {
    assert.deepEqual(applyAiOriginPolicy({ items: [], mode }), { ok: false, reason: "unknown_mode" });
  }
  const badItems = [[null], [[{}]], [null], {}, "items"];
  for (const items of badItems) {
    assert.deepEqual(applyAiOriginPolicy({ items, mode: "keep" }), { ok: false, reason: "invalid_items" });
  }
});

// 目的: 10万件の項目を keep モードで渡しても例外なく全件を kept に入れること
test("10万件の項目を keep モードで全件残す", () => {
  const items = Array.from({ length: 100_000 }, (_, i) => ({ i }));
  const result = applyAiOriginPolicy({ items, mode: "keep" });
  assert.equal(result.ok, true);
  assert.equal(result.kept.length, 100_000);
  assert.equal(result.excluded.length, 0);
  assert.equal(result.review.length, 0);
});

// 目的: assessment が null や数値などの不正値でも例外なく扱い、判定なしは keep、不正値は unknown になること
test("assessment の不正値は判定なし・unknown として扱う", () => {
  const nullResult = applyAiOriginPolicy({ items: [{ id: 1, assessment: null }], mode: "exclude" });
  assert.equal(nullResult.kept.length, 1);
  assert.equal(nullResult.kept[0].provenance.origin, "unknown");

  const numResult = applyAiOriginPolicy({ items: [{ id: 2, assessment: 42 }], mode: "exclude" });
  assert.equal(numResult.excluded.length, 1);
  assert.equal(numResult.excluded[0].provenance.origin, "unknown");
});

// 目的: origin の各種類が正しい provenance に写り、hold モードでは保留へ入ること
test("origin の写像と hold モードの振り分け", () => {
  const items = [
    { assessment: { origin: "user_labeled_ai", decision: "exclude", reasons: [] } },
    { assessment: { origin: "suspected_ai", decision: "review", reasons: [] } },
    { assessment: { origin: "user_labeled_human", decision: "keep", reasons: [] } },
    { assessment: { origin: "conflicted", decision: "review", reasons: [] } },
  ];
  const result = applyAiOriginPolicy({ items, mode: "hold" });
  assert.deepEqual(result.review.map((x) => x.provenance.origin), ["ai_suspected", "ai_suspected", "unknown"]);
  assert.deepEqual(result.kept.map((x) => x.provenance.origin), ["human_or_unchecked"]);
});

// 目的: JSON 由来の __proto__ という鍵で Object.prototype を汚染せず、入力の凍結済みオブジェクトでも例外が出ないこと
test("__proto__ の鍵で汚染されず、凍結された入力でも例外が出ない", () => {
  const items = JSON.parse('[{"__proto__":{"origin":"polluted"},"id":"x"}]');
  const result = applyAiOriginPolicy({ items, mode: "keep" });
  assert.equal(result.ok, true);
  assert.equal({}.origin, undefined);
  assert.equal({}.provenance, undefined);

  const frozen = Object.freeze({ id: "f", assessment: Object.freeze({ origin: "unknown", decision: "keep", reasons: [] }) });
  assert.equal(applyAiOriginPolicy({ items: [frozen], mode: "exclude" }).kept.length, 1);
});
