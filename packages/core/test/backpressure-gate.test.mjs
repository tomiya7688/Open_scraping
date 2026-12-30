import assert from "node:assert/strict";
import test from "node:test";

import { BackpressureGate } from "../dist/backpressure-gate.js";

test("上限までは即座に取得できる", async () => {
  const gate = new BackpressureGate(2);
  await gate.acquire();
  await gate.acquire();
  assert.equal(gate.inFlight, 2);
  assert.equal(gate.waiting, 0);
});

test("超過は待機し、解放で再開する", async () => {
  const gate = new BackpressureGate(1);
  const r1 = await gate.acquire();
  let got = false;
  const p = gate.acquire().then((r) => {
    got = true;
    return r;
  });
  await Promise.resolve();
  assert.equal(got, false);
  assert.equal(gate.waiting, 1);
  r1();
  await p;
  assert.equal(got, true);
  assert.equal(gate.inFlight, 1);
  assert.equal(gate.waiting, 0);
});

test("待機はFIFO順", async () => {
  const gate = new BackpressureGate(1);
  const r0 = await gate.acquire();
  const order = [];
  const ps = [1, 2, 3].map((n) =>
    gate.acquire().then((r) => {
      order.push(n);
      r();
    }),
  );
  r0();
  await Promise.all(ps);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(gate.inFlight, 0);
});

test("release は冪等", async () => {
  const gate = new BackpressureGate(1);
  const r = await gate.acquire();
  r();
  r();
  assert.equal(gate.inFlight, 0);
  await gate.acquire();
  let got = false;
  gate.acquire().then(() => {
    got = true;
  });
  r();
  await Promise.resolve();
  assert.equal(got, false);
  assert.equal(gate.inFlight, 1);
});

test("不正な limit は RangeError", () => {
  for (const v of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => new BackpressureGate(v), RangeError);
  }
});

test("同時10件でも inFlight は limit を超えない", async () => {
  const gate = new BackpressureGate(3);
  let max = 0;
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      const r = await gate.acquire();
      max = Math.max(max, gate.inFlight);
      await new Promise((res) => setImmediate(res));
      r();
    }),
  );
  assert.ok(max <= 3);
  assert.equal(gate.inFlight, 0);
});
