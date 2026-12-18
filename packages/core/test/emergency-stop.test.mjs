import assert from "node:assert/strict";
import test from "node:test";

import { EmergencyStop } from "../dist/index.js";

test("triggerは冪等で、ハンドラは1回だけ呼ばれる", async () => {
  const stop = new EmergencyStop(() => 100);
  let calls = 0;
  stop.onStop(() => {
    calls += 1;
  });
  const a = await stop.trigger("esc");
  const b = await stop.trigger("mouse");
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  assert.equal(b.state, "stopped");
});

test("停止後のadmitは拒否される", async () => {
  const stop = new EmergencyStop();
  assert.deepEqual(stop.admit(), { ok: true });
  await stop.trigger("esc");
  assert.deepEqual(stop.admit(), { ok: false, reason: "emergency_stopped" });
});

test("resetは利用者の明示確認が必要", async () => {
  const stop = new EmergencyStop();
  await stop.trigger("esc");
  assert.deepEqual(stop.reset(), { ok: false, reason: "confirmation_required" });
  assert.deepEqual(stop.reset({ confirmedBy: "auto" }), { ok: false, reason: "confirmation_required" });
  assert.equal(stop.admit().ok, false);
  assert.deepEqual(stop.reset({ confirmedBy: "user" }), { ok: true });
  assert.deepEqual(stop.admit(), { ok: true });
});

test("onStopの例外は他のハンドラを止めず記録される", async () => {
  const stop = new EmergencyStop();
  let second = false;
  stop.onStop(() => {
    throw new Error("boom");
  });
  stop.onStop(() => {
    second = true;
  });
  const snap = await stop.trigger("monitor_lost");
  assert.equal(second, true);
  assert.deepEqual(snap.handler_failures, [{ index: 0, message: "boom" }]);
});

test("snapshotは最初のsourceと時刻を保持する", async () => {
  let now = 500;
  const stop = new EmergencyStop(() => now);
  assert.equal(stop.snapshot().state, "armed");
  await stop.trigger("esc");
  now = 900;
  await stop.trigger("mouse");
  const snap = stop.snapshot();
  assert.equal(snap.source, "esc");
  assert.equal(snap.triggered_at_ms, 500);
});
