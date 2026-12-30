import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateEqualShares, makeProfile } from '../search-planner.mjs';

const counts = (r) => r.allocations.map((a) => a.count);

test('余りは入力順に配る', () => {
  const r = allocateEqualShares({ total: 10, sources: ['a', 'b', 'c'] });
  assert.deepEqual(counts(r), [4, 3, 3]);
});

test('重み付き配分と合計一致', () => {
  const r = allocateEqualShares({ total: 10, sources: ['a', 'b'], weights: [3, 1] });
  assert.equal(counts(r).reduce((x, y) => x + y, 0), 10);
  assert.deepEqual(counts(r), [8, 2]);
});

test('0重みは0件', () => {
  const r = allocateEqualShares({ total: 5, sources: ['a', 'b', 'c'], weights: [0, 1, 1] });
  assert.deepEqual(counts(r), [0, 3, 2]);
});

test('不正入力を拒否', () => {
  assert.equal(allocateEqualShares({ total: -1, sources: ['a'] }).ok, false);
  assert.equal(allocateEqualShares({ total: 1.5, sources: ['a'] }).ok, false);
  assert.equal(allocateEqualShares({ total: 1, sources: [] }).ok, false);
  assert.equal(allocateEqualShares({ total: 1, sources: ['a'], weights: [1, 2] }).ok, false);
});

test('重複名を拒否', () => {
  assert.equal(allocateEqualShares({ total: 3, sources: ['a', 'a'] }).ok, false);
});

test('makeProfile', () => {
  assert.equal(makeProfile({ name: '', sources: ['a'] }).ok, false);
  const r = makeProfile({ name: 'p', sources: ['a'], perSourceLimit: 5 });
  assert.deepEqual(r.profile, { name: 'p', sources: ['a'], perSourceLimit: 5 });
});
