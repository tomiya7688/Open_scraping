import assert from "node:assert/strict";
import test from "node:test";

import {
  carryOverRetryBudget,
  decideRetry,
  mayRetryAfterResume,
  parseRetryAfter,
  retryRecordsFromJournal,
} from "../dist/index.js";

const HOUR_MS = 3600000;
const NOW = 1700000000000;

/*
{
  "責務": "再試行判定の戻り値が規定の形かを検証する",
  "処理": "retry が真偽値であること、retry:true なら delayMs と nextAttemptAt が有限な数で、delayMs が 0 以上かつ 1時間以下であることを確認する。retry:false なら reason 文字列があることを確認する",
  "引数": "d: decideRetry の戻り値",
  "戻り値": "なし（形が不正なら assert が失敗する）"
}
*/
function assertDecisionShape(d) {
  assert.equal(typeof d, "object");
  assert.notEqual(d, null);
  assert.equal(typeof d.retry, "boolean");
  if (d.retry) {
    assert.ok(Number.isFinite(d.delayMs), "delayMs は有限な数");
    assert.ok(Number.isFinite(d.nextAttemptAt), "nextAttemptAt は有限な数");
    assert.ok(d.delayMs >= 0, "delayMs は0以上");
    assert.ok(d.delayMs <= HOUR_MS, "delayMs は1時間以下");
  } else {
    assert.equal(typeof d.reason, "string");
  }
}

// Retry-After が巨大な数字・負数・空文字・非ASCII でも例外にならず、待ち時間は1時間を超えないこと
test("Retry-After の異常値は例外にならず、待ち時間は1時間以下", () => {
  const values = [
    "9999999999",
    "1" + "0".repeat(308),
    "1e308",
    "-1",
    "-9999999999999",
    "",
    "   ",
    "１２",
    "٣",
    "3秒",
    "\u0000",
    "🙂",
  ];
  for (const v of values) {
    let retryAfterMs;
    assert.doesNotThrow(() => {
      retryAfterMs = parseRetryAfter(v, NOW);
    }, `parseRetryAfter が例外を投げた: ${JSON.stringify(v)}`);
    const d = decideRetry({
      status: 429,
      attempt: 1,
      maxAttempts: 5,
      retryAfterMs,
      nowMs: NOW,
      baseDelayMs: 1000,
    });
    assertDecisionShape(d);
  }

  // 負数・空・非ASCII 数字は解釈しない（null）
  for (const v of ["-1", "", "１２", "٣", "1e308"]) {
    assert.equal(parseRetryAfter(v, NOW), null, `解釈しないはずの値: ${JSON.stringify(v)}`);
  }
  // 巨大な10桁の秒数は1日で切られ、decideRetry では1時間で切られる
  const huge = parseRetryAfter("9999999999", NOW);
  assert.notEqual(huge, null);
  const capped = decideRetry({ status: 503, attempt: 1, maxAttempts: 5, retryAfterMs: huge, nowMs: NOW, baseDelayMs: 1000 });
  assert.deepEqual(capped, { retry: true, delayMs: HOUR_MS, nextAttemptAt: NOW + HOUR_MS });
});

// HTTP 日付の形式が壊れている時は null となり、decideRetry は既定の指数バックオフになること
test("壊れた HTTP 日付は既定の扱い（指数バックオフ）になる", () => {
  const broken = [
    "Wed, 99 Foo 2026 25:61:00 GMT",
    "Wed, 21 Oct 2026 07:28:00",
    "Wed, 21 Oct 2026 07:28:00 GMT extra",
    "21 Oct 2026 07:28:00 GMT",
    "Wed, 21 Oct 2026 07:28:00 UTC",
  ];
  for (const v of broken) {
    assert.equal(parseRetryAfter(v, NOW), null, `壊れた日付は null: ${v}`);
    const withHeader = decideRetry({
      status: 429,
      attempt: 2,
      maxAttempts: 5,
      retryAfterMs: parseRetryAfter(v, NOW),
      nowMs: NOW,
      baseDelayMs: 1000,
    });
    const withoutHeader = decideRetry({
      status: 429,
      attempt: 2,
      maxAttempts: 5,
      nowMs: NOW,
      baseDelayMs: 1000,
    });
    assert.deepEqual(withHeader, withoutHeader, `既定の扱いと一致しない: ${v}`);
    assert.deepEqual(withHeader, { retry: true, delayMs: 2000, nextAttemptAt: NOW + 2000 });
  }
});

// 試行回数・上限回数が負数や NaN のときは、例外（TypeError・RangeError）で示し、無言の戻り値にならないこと
test("attempt と maxAttempts の負数・NaN は例外で止まる", () => {
  const base = { status: 503, nowMs: NOW, baseDelayMs: 1000 };
  const typeCases = [NaN, Infinity, 1.5];
  for (const v of typeCases) {
    assert.throws(() => decideRetry({ ...base, attempt: v, maxAttempts: 3 }), TypeError);
    assert.throws(() => decideRetry({ ...base, attempt: 1, maxAttempts: v }), TypeError);
  }
  const rangeCases = [-1, 0, -Number.MAX_SAFE_INTEGER];
  for (const v of rangeCases) {
    assert.throws(() => decideRetry({ ...base, attempt: v, maxAttempts: 3 }), RangeError);
    assert.throws(() => decideRetry({ ...base, attempt: 1, maxAttempts: v }), RangeError);
  }
  // 正常な入力に対しては、同じ関数が例外なく判定を返す
  assertDecisionShape(decideRetry({ ...base, attempt: 1, maxAttempts: 3 }));
});

// seq が重複・逆順・欠番の記録を渡しても例外にならず、試行の形が保たれること
test("retryRecordsFromJournal は seq の重複・逆順・欠番で落ちない", () => {
  const events = [
    { seq: 3, kind: "started", node_id: "n1", at: 30 },
    { seq: 1, kind: "started", node_id: "n1", at: 10 },
    { seq: 1, kind: "completed", node_id: "n1", at: 11 },
    { seq: 10, kind: "started", node_id: "n1", at: 100 },
    { seq: 10, kind: "failed", node_id: "n2", at: 101 },
    { seq: 2, kind: "completed", node_id: "orphan", at: 5 },
  ];
  let records;
  assert.doesNotThrow(() => {
    records = retryRecordsFromJournal(events);
  });
  assert.ok(Array.isArray(records));
  // started は n1 に3件あるので、試行は3件になる
  assert.deepEqual(
    records.map((r) => [r.key, r.attempt]),
    [
      ["n1", 1],
      ["n1", 2],
      ["n1", 3],
    ],
  );
  for (const r of records) {
    assert.ok(Number.isInteger(r.attempt) && r.attempt >= 1);
    assert.ok(Number.isFinite(r.at));
    assert.ok(["requested", "succeeded", "failed"].includes(r.outcome));
  }
  // 逆順・欠番だけの入力も例外にならない
  assert.doesNotThrow(() =>
    retryRecordsFromJournal([
      { seq: 1000000, kind: "started", node_id: "x", at: 1 },
      { seq: -5, kind: "failed", node_id: "x", at: 0 },
    ]),
  );
});

// 負数の予算（負の時刻・負の試行数）から再構成しても例外にならず、上限の判定が壊れないこと
test("mayRetryAfterResume は負数の予算から再構成しても例外にならない", () => {
  const records = [{ key: "k", attempt: 1, at: -1e308, outcome: "requested" }];
  let states;
  assert.doesNotThrow(() => {
    states = carryOverRetryBudget(records);
  });
  assert.equal(states.length, 1);
  assert.equal(states[0].attemptsUsed, 1);
  assert.equal(states[0].inDoubt, true);
  assert.equal(states[0].lastAttemptAt, -1e308);
  assert.equal(typeof mayRetryAfterResume(states[0], 3), "boolean");
  assert.equal(mayRetryAfterResume(states[0], 3), true);

  // 手で作った負の試行数の状態でも、真偽値を返す
  const negative = { key: "k", attemptsUsed: -5, lastAttemptAt: -1, inDoubt: false, succeeded: false };
  assert.equal(mayRetryAfterResume(negative, 3), true);

  // 上限回数が負数・NaN の時は RangeError で止まる
  for (const v of [-1, 0, NaN, 1.5]) {
    assert.throws(() => mayRetryAfterResume(negative, v), RangeError);
  }
  // 時刻が有限でない記録は carryOverRetryBudget で TypeError になる
  assert.throws(
    () => carryOverRetryBudget([{ key: "k", attempt: 1, at: -Infinity, outcome: "failed" }]),
    TypeError,
  );
});
