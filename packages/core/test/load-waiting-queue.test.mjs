import test from "node:test";
import assert from "node:assert/strict";
import { WaitingBoundedQueue } from "../dist/index.js";

// 負荷試験用の件数と容量
const TOTAL = 10000;
const CAPACITY = 8;
// 全体の時間上限（ミリ秒）
const TIME_LIMIT_MS = 5000;

// 手動で進める偽の時計（個々のタイマーを指定して発火できる）
function manualClock() {
  const timers = [];
  return {
    setTimer(fn, ms) {
      const t = { fn, ms, active: true };
      timers.push(t);
      return () => {
        t.active = false;
      };
    },
    // 指定順（登録順のindex）のタイマーだけ発火する。キャンセル済みは発火しない
    fireAt(index) {
      const t = timers[index];
      if (t && t.active) {
        t.active = false;
        t.fn();
      }
    },
    count() {
      return timers.length;
    },
  };
}

// 次のイベントループまで譲る
const yieldLoop = () => new Promise((resolve) => setImmediate(resolve));

// 容量8のキューに対し、10000件の offerWait と take を並列に走らせても、同時保持件数が容量を超えず、件数・順序が一致し、5秒以内に終わることを確かめる
test("負荷: 10000件の offerWait/take を並列に回しても容量・件数・FIFO・時間上限を守る", { timeout: TIME_LIMIT_MS }, async () => {
  const started = performance.now();
  const q = new WaitingBoundedQueue(CAPACITY);

  // 観測した保持件数の最大値
  let maxSize = 0;
  const observe = () => {
    if (q.size > maxSize) maxSize = q.size;
  };

  // 投入側: 全件を同じ同期区間で開始し、待機者のFIFO順を投入順に一致させる
  const offers = [];
  for (let i = 0; i < TOTAL; i++) {
    offers.push(q.offerWait(i, TIME_LIMIT_MS));
    observe();
  }

  // 取り出し側: 空なら譲って再試行し、取り出した値を記録する
  const received = [];
  while (received.length < TOTAL) {
    const r = q.take();
    observe();
    if (r.ok) {
      received.push(r.value);
    } else {
      await yieldLoop();
    }
  }

  const results = await Promise.all(offers);
  const accepted = results.filter((r) => r.ok).length;
  const elapsed = performance.now() - started;

  // 同時に保持する件数は容量を超えない
  assert.ok(maxSize <= CAPACITY, `最大保持件数 ${maxSize} が容量 ${CAPACITY} を超えた`);
  // 投入件数と取り出し件数が一致する（取りこぼし・重複なし）
  assert.equal(accepted, TOTAL);
  assert.equal(received.length, TOTAL);
  assert.equal(new Set(received).size, TOTAL);
  // 取り出し順が投入順（FIFO）と一致する
  assert.deepEqual(received, Array.from({ length: TOTAL }, (_, i) => i));
  // 全体が時間上限以内に終わる
  assert.ok(elapsed < TIME_LIMIT_MS, `所要時間 ${elapsed.toFixed(0)}ms が上限 ${TIME_LIMIT_MS}ms を超えた`);
  assert.equal(q.size, 0);
  assert.equal(q.waiting, 0);
});

// 待機中の1件が時間切れになっても、残りの待機者の順序と要素が壊れないことを確かめる
test("負荷相当: 時間切れした待機者が抜けても残りの待機者はFIFOで届く", async () => {
  const c = manualClock();
  const q = new WaitingBoundedQueue(1, c);
  await q.offerWait("a", 10);
  const pB = q.offerWait("b", 10);
  const pC = q.offerWait("c", 10);
  const pD = q.offerWait("d", 10);
  assert.equal(q.waiting, 3);

  // 中央の待機者 c だけ時間切れにする（タイマーは待機者の登録順。a は即受理されるためタイマーなし、b=0・c=1・d=2）
  c.fireAt(1);
  assert.deepEqual(await pC, { ok: false, reason: "timeout" });
  assert.equal(q.waiting, 2);

  // 残りはFIFOで、b → d の順に届く
  assert.deepEqual(q.take(), { ok: true, value: "a" });
  assert.deepEqual(await pB, { ok: true });
  assert.deepEqual(q.take(), { ok: true, value: "b" });
  assert.deepEqual(await pD, { ok: true });
  assert.deepEqual(q.take(), { ok: true, value: "d" });
  assert.deepEqual(q.take(), { ok: false, reason: "empty" });
  assert.equal(q.waiting, 0);
});
