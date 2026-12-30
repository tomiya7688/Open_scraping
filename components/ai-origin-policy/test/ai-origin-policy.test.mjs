import assert from "node:assert/strict";
import test from "node:test";

import { applyAiOriginPolicy } from "../ai-origin-policy.mjs";

// AI疑いの判定（既存フィルターの出力形）
const aiItem = (id) => ({
  id,
  assessment: { origin: "user_labeled_ai", decision: "exclude", reasons: ["EXACT_HASH_USER_LABEL_AI"] }
});
// 判定なし（検知なし）の項目
const plainItem = (id) => ({ id });
// 人間ラベルの項目
const humanItem = (id) => ({
  id,
  assessment: { origin: "user_labeled_human", decision: "keep", reasons: ["EXACT_HASH_USER_LABEL_HUMAN"] }
});
// 保留候補（来歴が決まらない）の項目
const reviewItem = (id) => ({
  id,
  assessment: { origin: "unknown", decision: "review", reasons: ["DETECTOR_HIGH_SCORE_NOT_PROOF"] }
});

test("exclude は decision が keep 以外の項目を除外する", () => {
  const r = applyAiOriginPolicy({ items: [aiItem("a"), plainItem("b"), humanItem("c")], mode: "exclude" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.excluded.map((x) => x.id), ["a"]);
  assert.deepEqual(r.kept.map((x) => x.id), ["b", "c"]);
  assert.deepEqual(r.review, []);
});

test("hold は decision が keep 以外の項目を review へ入れる", () => {
  const r = applyAiOriginPolicy({ items: [aiItem("a"), reviewItem("b"), plainItem("c")], mode: "hold" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.review.map((x) => x.id), ["a", "b"]);
  assert.deepEqual(r.kept.map((x) => x.id), ["c"]);
  assert.deepEqual(r.excluded, []);
});

test("keep は全件を残し、除外も保留もしない", () => {
  const items = [aiItem("a"), reviewItem("b"), humanItem("c"), plainItem("d")];
  const r = applyAiOriginPolicy({ items, mode: "keep" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.kept.map((x) => x.id), ["a", "b", "c", "d"]);
  assert.deepEqual(r.excluded, []);
  assert.deepEqual(r.review, []);
});

test("件数は入力と出力の合計で一致する", () => {
  const items = [aiItem("a"), reviewItem("b"), humanItem("c"), plainItem("d")];
  for (const mode of ["exclude", "hold", "keep"]) {
    const r = applyAiOriginPolicy({ items, mode });
    assert.equal(r.kept.length + r.excluded.length + r.review.length, items.length);
  }
});

test("各項目に provenance が付き、policy はモードと一致する", () => {
  const r = applyAiOriginPolicy({ items: [aiItem("a"), humanItem("b"), reviewItem("c"), plainItem("d")], mode: "hold" });
  const all = [...r.kept, ...r.excluded, ...r.review];
  const byId = Object.fromEntries(all.map((x) => [x.id, x.provenance]));
  assert.deepEqual(byId.a, { origin: "ai_suspected", policy: "hold" });
  assert.deepEqual(byId.b, { origin: "human_or_unchecked", policy: "hold" });
  assert.deepEqual(byId.c, { origin: "unknown", policy: "hold" });
  assert.deepEqual(byId.d, { origin: "unknown", policy: "hold" });
});

test("source_claimed_ai と suspected_ai は ai_suspected になる", () => {
  const items = [
    { id: "s", assessment: { origin: "source_claimed_ai", decision: "review", reasons: [] } },
    { id: "t", assessment: { origin: "suspected_ai", decision: "review", reasons: [] } }
  ];
  const r = applyAiOriginPolicy({ items, mode: "keep" });
  assert.deepEqual(r.kept.map((x) => x.provenance.origin), ["ai_suspected", "ai_suspected"]);
});

test("conflicted と mixed は unknown になる", () => {
  const items = [
    { id: "c", assessment: { origin: "conflicted", decision: "review", reasons: [] } },
    { id: "m", assessment: { origin: "mixed", decision: "review", reasons: [] } }
  ];
  const r = applyAiOriginPolicy({ items, mode: "keep" });
  assert.deepEqual(r.kept.map((x) => x.provenance.origin), ["unknown", "unknown"]);
});

test("未知のモードは unknown_mode で拒否する", () => {
  assert.deepEqual(applyAiOriginPolicy({ items: [], mode: "delete" }), { ok: false, reason: "unknown_mode" });
  assert.deepEqual(applyAiOriginPolicy({ items: [] }), { ok: false, reason: "unknown_mode" });
});

test("items が配列でない、または要素が不正なら invalid_items", () => {
  assert.deepEqual(applyAiOriginPolicy({ items: "x", mode: "keep" }), { ok: false, reason: "invalid_items" });
  assert.deepEqual(applyAiOriginPolicy({ items: [null], mode: "keep" }), { ok: false, reason: "invalid_items" });
  assert.deepEqual(applyAiOriginPolicy({ items: [[]], mode: "keep" }), { ok: false, reason: "invalid_items" });
});

test("入力項目は変更されない", () => {
  const item = aiItem("a");
  const snapshot = JSON.stringify(item);
  applyAiOriginPolicy({ items: [item], mode: "exclude" });
  assert.equal(JSON.stringify(item), snapshot);
});
