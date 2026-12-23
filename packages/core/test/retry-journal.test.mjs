import test from "node:test";
import assert from "node:assert/strict";
import { carryOverRetryBudget, retryRecordsFromJournal } from "../dist/index.js";

test("started→completed の試行は succeeded", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "a", at: 1000 },
    { seq: 2, kind: "completed", node_id: "a", at: 1100, output: 1 },
  ]);
  assert.deepEqual(records, [{ key: "a", attempt: 1, at: 1000, outcome: "succeeded" }]);
});

test("started→failed の試行は failed", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "a", at: 1000 },
    { seq: 2, kind: "failed", node_id: "a", at: 1100 },
  ]);
  assert.deepEqual(records, [{ key: "a", attempt: 1, at: 1000, outcome: "failed" }]);
});

test("started のみ（後続の結果なし）は requested", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "a", at: 1000 },
  ]);
  assert.deepEqual(records, [{ key: "a", attempt: 1, at: 1000, outcome: "requested" }]);
});

test("同じ node_id で failed, failed, started のみなら attempt は 1,2,3 で outcome は failed, failed, requested", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "a", at: 1000 },
    { seq: 2, kind: "failed", node_id: "a", at: 1100 },
    { seq: 3, kind: "started", node_id: "a", at: 2000 },
    { seq: 4, kind: "failed", node_id: "a", at: 2100 },
    { seq: 5, kind: "started", node_id: "a", at: 3000 },
  ]);
  assert.deepEqual(records, [
    { key: "a", attempt: 1, at: 1000, outcome: "failed" },
    { key: "a", attempt: 2, at: 2000, outcome: "failed" },
    { key: "a", attempt: 3, at: 3000, outcome: "requested" },
  ]);
});

test("node_id が別なら別々に扱い、出力は started の seq 順", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "b", at: 500 },
    { seq: 2, kind: "started", node_id: "a", at: 600 },
    { seq: 3, kind: "completed", node_id: "b", at: 700 },
    { seq: 4, kind: "failed", node_id: "a", at: 800 },
  ]);
  assert.deepEqual(records, [
    { key: "b", attempt: 1, at: 500, outcome: "succeeded" },
    { key: "a", attempt: 1, at: 600, outcome: "failed" },
  ]);
});

test("completed と failed は単独の記録を作らない", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "completed", node_id: "a", at: 100 },
    { seq: 2, kind: "failed", node_id: "a", at: 200 },
  ]);
  assert.deepEqual(records, []);
});

test("空配列は空配列", () => {
  assert.deepEqual(retryRecordsFromJournal([]), []);
});

test("配列でない入力は TypeError", () => {
  assert.throws(() => retryRecordsFromJournal(null), TypeError);
  assert.throws(() => retryRecordsFromJournal({ seq: 1 }), TypeError);
});

test("kind が不正な要素は TypeError", () => {
  assert.throws(
    () => retryRecordsFromJournal([{ seq: 1, kind: "unknown", node_id: "a", at: 1000 }]),
    TypeError,
  );
  assert.throws(
    () => retryRecordsFromJournal([
      { seq: 1, kind: "started", node_id: "a", at: 1000 },
      { seq: 2, node_id: "a", at: 1100 },
    ]),
    TypeError,
  );
});

test("carryOverRetryBudget に渡すと requested を含む key の inDoubt が true になる", () => {
  const records = retryRecordsFromJournal([
    { seq: 1, kind: "started", node_id: "a", at: 1000 },
    { seq: 2, kind: "failed", node_id: "a", at: 1100 },
    { seq: 3, kind: "started", node_id: "a", at: 2000 },
    { seq: 4, kind: "started", node_id: "b", at: 2100 },
    { seq: 5, kind: "completed", node_id: "b", at: 2200 },
  ]);
  const states = carryOverRetryBudget(records);
  assert.deepEqual(states, [
    { key: "a", attemptsUsed: 2, lastAttemptAt: 2000, inDoubt: true, succeeded: false },
    { key: "b", attemptsUsed: 1, lastAttemptAt: 2100, inDoubt: false, succeeded: true },
  ]);
});
