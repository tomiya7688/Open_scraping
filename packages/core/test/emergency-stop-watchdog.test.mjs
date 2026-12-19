import assert from "node:assert/strict";
import test from "node:test";

import { EmergencyStop } from "../dist/index.js";
import { EmergencyStopWatchdog } from "../dist/index.js";

// 注入用の時計と、停止ハンドラ回数を数えるセットアップ
function setup(timeoutMs = 1000) {
  const time = { t: 0, now() { return this.t; } };
  const stop = new EmergencyStop(() => time.t);
  const calls = [];
  stop.onStop((source) => { calls.push(source); });
  const dog = new EmergencyStopWatchdog(stop, { timeoutMs, clock: time });
  return { time, stop, dog, calls };
}

test("timeout未満ではalive:true、tripped:false", () => {
  const { time, dog, stop } = setup();
  time.t = 999;
  assert.deepEqual(dog.check(), { alive: true, tripped: false });
  assert.equal(stop.snapshot().state, "armed");
});

test("timeout以上でtripし、monitor_lostで停止する", async () => {
  const { time, dog, stop } = setup();
  time.t = 1000;
  assert.deepEqual(dog.check(), { alive: false, tripped: true });
  const snap = await stop.trigger("other");
  assert.equal(snap.state, "stopped");
  assert.equal(snap.source, "monitor_lost");
});

test("heartbeatでtimeoutが延長される", () => {
  const { time, dog } = setup();
  time.t = 900;
  dog.heartbeat();
  time.t = 1800;
  assert.deepEqual(dog.check(), { alive: true, tripped: false });
});

test("trip後のheartbeatでは自動復旧しない", async () => {
  const { time, dog, stop } = setup();
  time.t = 1000;
  dog.check();
  dog.heartbeat();
  assert.deepEqual(dog.check(), { alive: false, tripped: true });
  await stop.trigger("x");
  assert.equal(stop.snapshot().state, "stopped");
  assert.equal(stop.admit().ok, false);
});

test("二重のcheckでtriggerが二重に効かない", async () => {
  const { time, dog, stop, calls } = setup();
  time.t = 5000;
  dog.check();
  dog.check();
  await stop.trigger("monitor_lost");
  assert.deepEqual(calls, ["monitor_lost"]);
});

test("heartbeat未受信: 起動直後はtimeoutまで猶予し、超えたら監視喪失", () => {
  const { time, dog } = setup();
  time.t = 500;
  assert.deepEqual(dog.check(), { alive: true, tripped: false });
  time.t = 1000;
  assert.deepEqual(dog.check(), { alive: false, tripped: true });
});
