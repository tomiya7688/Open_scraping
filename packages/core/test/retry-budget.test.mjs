import test from "node:test";
import assert from "node:assert/strict";
import { carryOverRetryBudget, mayRetryAfterResume } from "../dist/index.js";

test("成功していない key で requested のみなら inDoubt が true で succeeded は false", () => {
  const states = carryOverRetryBudget([
    { key: "a", attempt: 1, at: 1000, outcome: "failed" },
    { key: "a", attempt: 2, at: 2000, outcome: "requested" },
  ]);
  assert.deepEqual(states, [
    { key: "a", attemptsUsed: 2, lastAttemptAt: 2000, inDoubt: true, succeeded: false },
  ]);
});

test("requested の後に succeeded があれば succeeded は true、inDoubt は requested の有無のまま", () => {
  const states = carryOverRetryBudget([
    { key: "a", attempt: 1, at: 1000, outcome: "requested" },
    { key: "a", attempt: 1, at: 1100, outcome: "succeeded" },
  ]);
  assert.equal(states[0].succeeded, true);
  assert.equal(states[0].inDoubt, true);
  assert.equal(states[0].attemptsUsed, 2);
});

test("succeeded の後に failed が来ても succeeded は消えない", () => {
  const states = carryOverRetryBudget([
    { key: "a", attempt: 1, at: 1000, outcome: "succeeded" },
    { key: "a", attempt: 2, at: 2000, outcome: "failed" },
  ]);
  assert.equal(states[0].succeeded, true);
  assert.equal(states[0].inDoubt, false);
});

test("key が別なら別々に集計し、出現順を保つ", () => {
  const states = carryOverRetryBudget([
    { key: "b", attempt: 1, at: 500, outcome: "failed" },
    { key: "a", attempt: 1, at: 1000, outcome: "requested" },
    { key: "b", attempt: 2, at: 700, outcome: "succeeded" },
  ]);
  assert.deepEqual(states, [
    { key: "b", attemptsUsed: 2, lastAttemptAt: 700, inDoubt: false, succeeded: true },
    { key: "a", attemptsUsed: 1, lastAttemptAt: 1000, inDoubt: true, succeeded: false },
  ]);
});

test("空の配列は空の配列を返す", () => {
  assert.deepEqual(carryOverRetryBudget([]), []);
});

test("配列でない入力は TypeError", () => {
  assert.throws(() => carryOverRetryBudget(null), TypeError);
  assert.throws(() => carryOverRetryBudget({}), TypeError);
});

test("不正な要素は TypeError", () => {
  assert.throws(() => carryOverRetryBudget([null]), TypeError);
  assert.throws(() => carryOverRetryBudget([{ key: "a", attempt: 1.5, at: 0, outcome: "failed" }]), TypeError);
  assert.throws(() => carryOverRetryBudget([{ key: "a", attempt: "1", at: 0, outcome: "failed" }]), TypeError);
  assert.throws(() => carryOverRetryBudget([{ key: "a", attempt: 1, at: "0", outcome: "failed" }]), TypeError);
  assert.throws(() => carryOverRetryBudget([{ key: "a", attempt: 1, at: NaN, outcome: "failed" }]), TypeError);
  assert.throws(() => carryOverRetryBudget([{ key: "a", attempt: 1, at: 0, outcome: "unknown" }]), TypeError);
});

test("mayRetryAfterResume: succeeded なら false", () => {
  const state = { key: "a", attemptsUsed: 1, lastAttemptAt: 0, inDoubt: false, succeeded: true };
  assert.equal(mayRetryAfterResume(state, 5), false);
});

test("mayRetryAfterResume: 試行数が上限に到達していれば false", () => {
  const state = { key: "a", attemptsUsed: 3, lastAttemptAt: 0, inDoubt: false, succeeded: false };
  assert.equal(mayRetryAfterResume(state, 3), false);
  assert.equal(mayRetryAfterResume(state, 2), false);
});

test("mayRetryAfterResume: inDoubt だけなら上限内は true", () => {
  const state = { key: "a", attemptsUsed: 2, lastAttemptAt: 0, inDoubt: true, succeeded: false };
  assert.equal(mayRetryAfterResume(state, 3), true);
});

test("mayRetryAfterResume: maxAttempts が不正なら RangeError", () => {
  const state = { key: "a", attemptsUsed: 0, lastAttemptAt: null, inDoubt: false, succeeded: false };
  assert.throws(() => mayRetryAfterResume(state, 0), RangeError);
  assert.throws(() => mayRetryAfterResume(state, -1), RangeError);
  assert.throws(() => mayRetryAfterResume(state, 1.5), RangeError);
  assert.throws(() => mayRetryAfterResume(state, NaN), RangeError);
});
