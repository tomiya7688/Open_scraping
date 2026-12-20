import assert from "node:assert/strict";
import test from "node:test";

import { ExecutionJournal, planResume, rebuildJournalState } from "../dist/execution-journal.js";

test("連番と注入時刻で追記し状態を再構成する", () => {
  const j = new ExecutionJournal(() => 7);
  j.append("started", "a");
  const r = j.append("completed", "a", { x: 1 });
  assert.equal(r.value.seq, 2);
  assert.equal(r.value.at, 7);
  const s = rebuildJournalState(j.snapshot());
  assert.deepEqual(s.value.completed.get("a"), { x: 1 });
});

test("未開始ノードの完了は拒否され記録されない", () => {
  const j = new ExecutionJournal();
  const r = j.append("completed", "a", 1);
  assert.deepEqual([r.ok, r.reason], [false, "not_started"]);
  assert.equal(j.snapshot().length, 0);
});

test("二重開始・終了後の記録・連番飛びを拒否する", () => {
  const j = new ExecutionJournal();
  j.append("started", "a");
  assert.equal(j.append("started", "a").reason, "already_started");
  j.append("completed", "a", 1);
  assert.equal(j.append("failed", "a").reason, "already_finished");
  const ev = j.snapshot();
  assert.equal(rebuildJournalState([{ ...ev[1], seq: 5 }]).reason, "bad_sequence");
});

test("再開は完了済みを復元し未完了だけを対象にする", () => {
  const j = new ExecutionJournal();
  j.append("started", "a");
  j.append("completed", "a", "A");
  j.append("started", "b");
  const p = planResume(j.snapshot(), ["a", "b", "c"]);
  assert.equal(p.value.restored.get("a"), "A");
  assert.deepEqual(p.value.pending, ["b", "c"]);
  assert.equal(planResume(j.snapshot(), ["a"]).ok, false);
});
