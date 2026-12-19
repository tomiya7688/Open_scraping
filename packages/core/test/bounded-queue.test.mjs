import assert from "node:assert/strict";
import test from "node:test";

import { BoundedQueue } from "../dist/index.js";

test("容量までは受理し、超えると full を返し要素を失わない", () => {
  const queue = new BoundedQueue(2);
  assert.deepEqual(queue.offer("a"), { ok: true });
  assert.deepEqual(queue.offer("b"), { ok: true });
  assert.deepEqual(queue.offer("c"), { ok: false, reason: "full" });
  assert.equal(queue.size, 2);
  assert.equal(queue.capacity, 2);
  // 拒否された要素は入らず、既存の要素はそのまま残る
  assert.deepEqual(queue.take(), { ok: true, value: "a" });
  assert.deepEqual(queue.take(), { ok: true, value: "b" });
});

test("take は投入順（FIFO）で取り出し、空のとき empty を返す", () => {
  const queue = new BoundedQueue(3);
  queue.offer(1);
  queue.offer(2);
  queue.offer(3);
  assert.deepEqual(queue.take(), { ok: true, value: 1 });
  assert.deepEqual(queue.take(), { ok: true, value: 2 });
  assert.deepEqual(queue.take(), { ok: true, value: 3 });
  assert.deepEqual(queue.take(), { ok: false, reason: "empty" });
  assert.equal(queue.size, 0);
});

test("不正な capacity は生成時に RangeError になる", () => {
  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => new BoundedQueue(bad), RangeError, `capacity=${bad}`);
  }
});

test("take で空きができた後の offer は成功する", () => {
  const queue = new BoundedQueue(1);
  assert.deepEqual(queue.offer("x"), { ok: true });
  assert.deepEqual(queue.offer("y"), { ok: false, reason: "full" });
  assert.deepEqual(queue.take(), { ok: true, value: "x" });
  assert.deepEqual(queue.offer("y"), { ok: true });
  assert.deepEqual(queue.take(), { ok: true, value: "y" });
});
