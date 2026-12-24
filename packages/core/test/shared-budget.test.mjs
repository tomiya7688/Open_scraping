import assert from "node:assert/strict";
import test from "node:test";

import { createSharedBudget } from "../dist/shared-budget.js";

/*
{
  "責務": "予約・枯渇・部分予約の禁止・release の上限・不正入力の扱いを確かめる",
  "処理": "createSharedBudget で予算を作り、各メソッドの戻り値と残量を assert する",
  "引数": "なし（node:test の test 関数が個別に呼ぶ）",
  "戻り値": "なし（条件が崩れると assert が失敗する）"
}
*/

test("初期残量は limit に等しい", () => {
  const budget = createSharedBudget(10);
  assert.equal(budget.remaining(), 10);
});

test("reserve は成功時に残量を減らし、ok:true と残量を返す", () => {
  const budget = createSharedBudget(10);
  assert.deepEqual(budget.reserve(3), { ok: true, remaining: 7 });
  assert.deepEqual(budget.reserve(7), { ok: true, remaining: 0 });
  assert.equal(budget.remaining(), 0);
});

test("残量ちょうどの予約は成功し、その後の予約は exhausted になる", () => {
  const budget = createSharedBudget(5);
  assert.equal(budget.reserve(5).ok, true);
  assert.deepEqual(budget.reserve(1), { ok: false, reason: "exhausted", remaining: 0 });
});

test("残量が足りない予約は exhausted を返し、残量を変えない", () => {
  const budget = createSharedBudget(4);
  assert.deepEqual(budget.reserve(5), { ok: false, reason: "exhausted", remaining: 4 });
  assert.equal(budget.remaining(), 4);
});

test("部分予約はしない（足りない場合は残りを含めて何も確保しない）", () => {
  const budget = createSharedBudget(10);
  assert.equal(budget.reserve(8).ok, true);
  assert.deepEqual(budget.reserve(3), { ok: false, reason: "exhausted", remaining: 2 });
  assert.equal(budget.remaining(), 2);
  assert.deepEqual(budget.reserve(2), { ok: true, remaining: 0 });
});

test("release は予約を戻して残量を増やす", () => {
  const budget = createSharedBudget(10);
  budget.reserve(6);
  assert.equal(budget.release(4), 8);
  assert.equal(budget.remaining(), 8);
});

test("release は limit を超えて残量を増やさない", () => {
  const budget = createSharedBudget(10);
  budget.reserve(2);
  assert.equal(budget.release(5), 10);
  assert.equal(budget.remaining(), 10);
  assert.equal(budget.release(1), 10);
});

test("不正な amount（0・負数・小数・NaN・非数値）は invalid_amount を返し、残量を変えない", () => {
  const budget = createSharedBudget(10);
  for (const amount of [0, -1, 1.5, Number.NaN, "3", undefined, null]) {
    assert.deepEqual(budget.reserve(amount), {
      ok: false,
      reason: "invalid_amount",
      remaining: 10,
    });
  }
  assert.equal(budget.remaining(), 10);
});

test("不正な amount の release は無視し、残量を変えない", () => {
  const budget = createSharedBudget(10);
  budget.reserve(4);
  assert.equal(budget.release(0), 6);
  assert.equal(budget.release(-2), 6);
  assert.equal(budget.release(Number.NaN), 6);
  assert.equal(budget.remaining(), 6);
});

test("limit が1以上の整数でなければ RangeError を投げる", () => {
  for (const limit of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "10", undefined]) {
    assert.throws(() => createSharedBudget(limit), RangeError);
  }
});

test("作成した予算は互いに独立した状態を持つ", () => {
  const first = createSharedBudget(3);
  const second = createSharedBudget(3);
  first.reserve(3);
  assert.equal(first.remaining(), 0);
  assert.equal(second.remaining(), 3);
});
