import assert from "node:assert/strict";
import test from "node:test";

import { combineVerdicts } from "../selection-combiner.mjs";

const item = (id, verdicts) => ({ id, verdicts });

test("all: 全フィルターが keep の時だけ keep", () => {
  const r = combineVerdicts({
    mode: "all",
    items: [item("a", { x: "keep", y: "keep" }), item("b", { x: "keep", y: "reject" })],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.rejected, ["b"]);
  assert.deepEqual(r.review, []);
});

test("any: 1つでも keep なら keep", () => {
  const r = combineVerdicts({
    mode: "any",
    items: [item("a", { x: "reject", y: "keep" }), item("b", { x: "reject", y: "reject" })],
  });
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.rejected, ["b"]);
});

test("all: review が1つでもあれば review", () => {
  const r = combineVerdicts({
    mode: "all",
    items: [item("a", { x: "keep", y: "review" })],
  });
  assert.deepEqual(r.review, ["a"]);
  assert.deepEqual(r.kept, []);
});

test("all: reject があれば review より reject を優先", () => {
  const r = combineVerdicts({
    mode: "all",
    items: [item("a", { x: "review", y: "reject" })],
  });
  assert.deepEqual(r.rejected, ["a"]);
  assert.deepEqual(r.review, []);
});

test("any: keep があれば review より keep を優先", () => {
  const r = combineVerdicts({
    mode: "any",
    items: [item("a", { x: "review", y: "keep" })],
  });
  assert.deepEqual(r.kept, ["a"]);
});

test("any: keep がなく review があれば review", () => {
  const r = combineVerdicts({
    mode: "any",
    items: [item("a", { x: "reject", y: "review" })],
  });
  assert.deepEqual(r.review, ["a"]);
  assert.deepEqual(r.rejected, []);
});

test("any: 全て reject なら reject", () => {
  const r = combineVerdicts({
    mode: "any",
    items: [item("a", { x: "reject", y: "reject" })],
  });
  assert.deepEqual(r.rejected, ["a"]);
});

test("全ての id が必ず1回だけ、入力順を保って出る", () => {
  const items = [
    item(3, { x: "keep" }),
    item("b", { x: "reject" }),
    item("a", { x: "review" }),
    item(1, { x: "keep", y: "review" }),
  ];
  const r = combineVerdicts({ mode: "all", items });
  assert.deepEqual(r.kept, [3]);
  assert.deepEqual(r.rejected, ["b"]);
  assert.deepEqual(r.review, ["a", 1]);
  const all = [...r.kept, ...r.rejected, ...r.review];
  assert.equal(all.length, items.length);
  assert.deepEqual(new Set(all), new Set([3, "b", "a", 1]));
});

test("reasons に各 id の判定内訳が入り、入力の verdicts は変更されない", () => {
  const verdicts = { x: "keep", y: "review" };
  const items = [item("a", verdicts)];
  const r = combineVerdicts({ mode: "all", items });
  assert.deepEqual(r.reasons.a, { mode: "all", decision: "review", verdicts: { x: "keep", y: "review" } });
  assert.deepEqual(items[0].verdicts, { x: "keep", y: "review" });
});

test("空の items は全て空の結果を返す", () => {
  const r = combineVerdicts({ mode: "any", items: [] });
  assert.deepEqual(r, { ok: true, kept: [], rejected: [], review: [], reasons: {} });
});

test("不正入力は例外にせず ok:false を返す", () => {
  assert.deepEqual(combineVerdicts({ mode: "all", items: "x" }), { ok: false, reason: "items_not_array" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [null] }), { ok: false, reason: "item_not_object" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [{ verdicts: { x: "keep" } }] }), { ok: false, reason: "invalid_id" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [{ id: "a" }] }), { ok: false, reason: "missing_verdicts" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [{ id: "a", verdicts: [] }] }), { ok: false, reason: "missing_verdicts" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [item("a", {})] }), { ok: false, reason: "empty_verdicts" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [item("a", { x: "maybe" })] }), { ok: false, reason: "unknown_verdict" });
  assert.deepEqual(combineVerdicts({ mode: "all", items: [item("a", { x: "keep" }), item("a", { x: "keep" })] }), { ok: false, reason: "duplicate_id" });
  assert.deepEqual(combineVerdicts({ mode: "none", items: [] }), { ok: false, reason: "invalid_mode" });
  assert.deepEqual(combineVerdicts({ items: [] }), { ok: false, reason: "invalid_mode" });
  assert.deepEqual(combineVerdicts(undefined), { ok: false, reason: "invalid_mode" });
});
