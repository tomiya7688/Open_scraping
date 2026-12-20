import test from "node:test";
import assert from "node:assert/strict";
import { WaitingBoundedQueue } from "../dist/index.js";

// 手動で進める偽の時計
function fakeClock() {
  const timers = new Set();
  return {
    setTimer(fn, ms) {
      const t = { fn, ms };
      timers.add(t);
      return () => timers.delete(t);
    },
    fire() {
      for (const t of [...timers]) {
        timers.delete(t);
        t.fn();
      }
    },
  };
}

test("空きがあれば即受理する", async () => {
  const q = new WaitingBoundedQueue(1, fakeClock());
  assert.deepEqual(await q.offerWait("a", 10), { ok: true });
});

test("満杯なら待機し、takeで起こされFIFOで投入される", async () => {
  const q = new WaitingBoundedQueue(1, fakeClock());
  await q.offerWait("a", 10);
  const p = q.offerWait("b", 10);
  assert.equal(q.waiting, 1);
  assert.deepEqual(q.take(), { ok: true, value: "a" });
  assert.deepEqual(await p, { ok: true });
  assert.equal(q.waiting, 0);
  assert.deepEqual(q.take(), { ok: true, value: "b" });
});

test("時間切れは拒否の値で返り、待機者から外れる", async () => {
  const c = fakeClock();
  const q = new WaitingBoundedQueue(1, c);
  await q.offerWait("a", 10);
  const p = q.offerWait("b", 10);
  c.fire();
  assert.deepEqual(await p, { ok: false, reason: "timeout" });
  assert.equal(q.waiting, 0);
  assert.deepEqual(q.take(), { ok: true, value: "a" });
  assert.deepEqual(q.take(), { ok: false, reason: "empty" });
});

test("timeoutMs=0 は待たず拒否し、不正値は RangeError", async () => {
  const q = new WaitingBoundedQueue(1, fakeClock());
  await q.offerWait("a", 10);
  assert.deepEqual(await q.offerWait("b", 0), { ok: false, reason: "timeout" });
  assert.throws(() => q.offerWait("c", -1), RangeError);
});
