import assert from "node:assert/strict";
import test from "node:test";

import { assessTextOrigin } from "../assess.mjs";

// 目的: 非オブジェクトの入力（null・undefined・文字列・配列・text 無し）を TypeError で拒否すること
test("非オブジェクトと text 欠落の入力は TypeError で拒否する", () => {
  for (const input of [null, undefined, "x", [], {}]) {
    assert.throws(() => assessTextOrigin(input), TypeError);
  }
});

// 目的: 未知のフィールドや、manual_labels の要素の未知フィールドを TypeError で拒否すること
test("未知のフィールドは TypeError で拒否する", () => {
  assert.throws(() => assessTextOrigin({ text: "", extra: 1 }), TypeError);
  assert.throws(
    () => assessTextOrigin({ text: "", manual_labels: [{ sha256: "0".repeat(64), origin: "mixed", extra: 1 }] }),
    TypeError,
  );
});

// 目的: 本文の上限（256KiB、UTF-8 バイト数）の境界で、ちょうどは通り、1バイト超は拒否すること
test("本文のバイト上限の境界を確かめる", () => {
  assert.equal(typeof assessTextOrigin({ text: "a".repeat(262_144) }).origin, "string");
  assert.throws(() => assessTextOrigin({ text: "a".repeat(262_145) }), TypeError);
  assert.equal(typeof assessTextOrigin({ text: "あ".repeat(87_381) }).origin, "string");
  assert.throws(() => assessTextOrigin({ text: "あ".repeat(87_382) }), TypeError);
});

// 目的: 10万文字の本文でも例外なく判定し、結果に本文そのものを含めず、バイト数だけを返すこと
test("10万文字の本文でも例外なく判定し本文を出力しない", () => {
  const text = "a".repeat(100_000);
  const result = assessTextOrigin({ text });
  assert.equal(result.origin, "unknown");
  assert.equal(result.text_bytes, 100_000);
  assert.equal(JSON.stringify(result).includes(text), false);
});

// 目的: manual_labels の件数超過（33件）と不正な sha256（大文字・短い）と origin を TypeError で拒否し、32件の不一致は例外なく通すこと
test("manual_labels の件数・sha256・origin の不正を拒否する", () => {
  const ok = { sha256: "0".repeat(64), origin: "human_written" };
  assert.throws(() => assessTextOrigin({ text: "", manual_labels: Array(33).fill(ok) }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", manual_labels: [{ sha256: "A".repeat(64), origin: "mixed" }] }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", manual_labels: [{ sha256: "a".repeat(63), origin: "mixed" }] }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", manual_labels: [{ sha256: "0".repeat(64), origin: "AI" }] }), TypeError);
  const result = assessTextOrigin({ text: "", manual_labels: Array(32).fill(ok) });
  assert.equal(result.evidence.matching_manual_labels, 0);
});

// 目的: detector の数値（NaN・Infinity・範囲外）と metadata（空文字・長すぎる evaluation_ref）を TypeError で拒否すること
test("detector の不正値を TypeError で拒否する", () => {
  const base = { score: 0.5, threshold: 0.5, model_id: "m", model_version: "1", language: "en" };
  for (const patch of [{ score: NaN }, { score: Infinity }, { score: -0.1 }, { score: 1.1 }, { threshold: 0 }, { model_id: "" }, { evaluation_ref: "x".repeat(257) }]) {
    assert.throws(() => assessTextOrigin({ text: "x".repeat(200), detector: { ...base, ...patch } }), TypeError);
  }
});

// 目的: source_claims の件数超過（17件）、policy の不正値・未知フィールドを TypeError で拒否し、空の本文は既定の review とすること
test("source_claims と policy の不正を拒否し、空の本文は review になる", () => {
  const claim = { origin: "mixed", kind: "page_metadata" };
  assert.throws(() => assessTextOrigin({ text: "", source_claims: Array(17).fill(claim) }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", policy: { unknown_action: "bogus" } }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", policy: { source_disclosure_action: "hold" } }), TypeError);
  assert.throws(() => assessTextOrigin({ text: "", policy: { extra: 1 } }), TypeError);
  const result = assessTextOrigin({ text: "" });
  assert.equal(result.origin, "unknown");
  assert.equal(result.decision, "review");
  assert.deepEqual(result.reasons, ["NO_ORIGIN_EVIDENCE"]);
});
