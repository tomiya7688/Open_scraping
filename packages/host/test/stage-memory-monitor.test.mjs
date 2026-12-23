import assert from "node:assert/strict";
import test from "node:test";

import { StageMemoryMonitor } from "../dist/stage-memory-monitor.js";

/*
{
  "責務": "条件が成立するか、タイムアウトまで短い間隔で待つ",
  "処理": "5ms ごとに predicate を確かめ、真になるか timeoutMs を過ぎたら解決する",
  "引数": "predicate: 判定関数 / timeoutMs: 最長待ち時間(ms)",
  "戻り値": "なし（Promise を解決する。成否は呼び出し側で assert する）"
}
*/
function waitUntil(predicate, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const id = setInterval(() => {
      if (predicate() || Date.now() - started > timeoutMs) {
        clearInterval(id);
        resolve();
      }
    }, 5);
  });
}

/*
{
  "責務": "指定時間だけ待つ",
  "処理": "setTimeout で ms 待って解決する",
  "引数": "ms: 待つ時間(ms)",
  "戻り値": "なし（Promise を解決する）"
}
*/
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// RSS の超過は Linux 限定で確認する（他OSでは期待値を分けず、試験自体を skip する）
test("自分自身の pid を 1 バイト上限で監視すると、Linux では onExceeded が呼ばれる", { skip: process.platform !== "linux" }, async () => {
  const calls = [];
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => [{ stage: "Fetch", pid: process.pid }],
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
  });

  monitor.start();
  await waitUntil(() => calls.length > 0, 2000);
  monitor.stop();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].ok, false);
  assert.equal(calls[0].exceeded[0].stage, "Fetch");
  assert.equal(calls[0].exceeded[0].max_memory_bytes, 1);
  assert.ok(calls[0].exceeded[0].rss_bytes > 1);
});

test("上限を非常に大きくすると onExceeded は呼ばれない", async () => {
  const calls = [];
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: Number.MAX_SAFE_INTEGER }],
    pidsOf: () => [{ stage: "Fetch", pid: process.pid }],
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
  });

  monitor.start();
  await delay(80);
  monitor.stop();

  assert.equal(calls.length, 0);
});

test("同じ超過の組は繰り返し通知されない", async () => {
  const calls = [];
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => [{ stage: "Fetch", pid: process.pid }],
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
  });

  monitor.start();
  await delay(120);
  monitor.stop();

  assert.ok(calls.length <= 1);
});

test("stop() の後は onExceeded が呼ばれない。二重に stop しても安全", async () => {
  const calls = [];
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => [{ stage: "Fetch", pid: process.pid }],
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
  });

  monitor.start();
  monitor.stop();
  monitor.stop();
  await delay(80);

  assert.equal(calls.length, 0);
});

test("測れない pid（存在しない大きな値）だけなら onExceeded は呼ばれない", async () => {
  const calls = [];
  const errors = [];
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => [{ stage: "Fetch", pid: 2147483646 }],
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
    onError: (error) => errors.push(error),
  });

  monitor.start();
  await delay(80);
  monitor.stop();

  assert.equal(calls.length, 0);
  assert.equal(errors.length, 0);
});

// RSS の超過は Linux 限定で確認する（他OSでは試験自体を skip する）
test("pidsOf が例外を投げても onError に渡し、次の周期で監視を続ける", { skip: process.platform !== "linux" }, async () => {
  const calls = [];
  const errors = [];
  let attempts = 0;
  const monitor = new StageMemoryMonitor({
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => {
      attempts += 1;
      if (attempts === 1) throw new Error("一時的な失敗");
      return [{ stage: "Fetch", pid: process.pid }];
    },
    intervalMs: 10,
    onExceeded: (verdict) => calls.push(verdict),
    onError: (error) => errors.push(error),
  });

  monitor.start();
  await waitUntil(() => calls.length > 0 || attempts >= 3, 2000);
  monitor.stop();

  assert.equal(errors.length, 1);
  assert.ok(attempts >= 2);
  // 復旧後の周期で超過が通知されることを確認する
  assert.equal(calls.length, 1);
});

test("不正な intervalMs と limits はコンストラクタで例外になる", () => {
  const base = {
    limits: [{ stage: "Fetch", max_memory_bytes: 1 }],
    pidsOf: () => [],
    onExceeded: () => {},
  };

  for (const intervalMs of [5, 9.5, Number.NaN, "10", -1, Number.POSITIVE_INFINITY]) {
    assert.throws(() => new StageMemoryMonitor({ ...base, intervalMs }));
  }

  assert.throws(() => new StageMemoryMonitor({ ...base, intervalMs: 10, limits: "Fetch" }));
  assert.throws(() => new StageMemoryMonitor({ ...base, intervalMs: 10, limits: undefined }));
  assert.throws(
    () =>
      new StageMemoryMonitor({
        ...base,
        intervalMs: 10,
        limits: [{ stage: "", max_memory_bytes: 1 }],
      }),
  );
  assert.throws(
    () =>
      new StageMemoryMonitor({
        ...base,
        intervalMs: 10,
        limits: [{ stage: "Fetch", max_memory_bytes: -1 }],
      }),
  );
});
