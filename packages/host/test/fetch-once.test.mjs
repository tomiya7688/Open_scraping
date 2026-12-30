import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { fetchWithRetry } from "../dist/index.js";

// 接続先（実際には接続しない。注入した接続関数が使われる）
const TARGET = { scheme: "https", hostname: "example.test", port: 443, href: "https://example.test/" };
const GRANT = {};
const REQ = { host: "example.test", path: "/" };

// 応答の組み立て（Connection: close の平文 HTTP/1.1）
const res = (line, extra = "", body = "") =>
  `HTTP/1.1 ${line}\r\n${extra}Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
const OK_200 = res("200 OK", "", "ok");
const R_429 = res("429 Too Many Requests", "", "slow");
const R_503 = res("503 Service Unavailable", "", "busy");
const R_404 = res("404 Not Found", "", "nope");

// 127.0.0.1 の平文 TCP サーバーを立てる。接続ごとに replies の次の応答を返し、要求を受けてから閉じる。外部へは出ない
async function startServer(replies) {
  let served = 0;
  const sockets = new Set();
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
    s.on("close", () => sockets.delete(s));
    let got = "";
    let replied = false;
    s.on("data", (d) => {
      got += d.toString("latin1");
      if (!replied && got.includes("\r\n\r\n")) {
        replied = true;
        const reply = replies[Math.min(served, replies.length - 1)];
        served += 1;
        s.end(reply);
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: server.address().port,
    served: () => served,
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}

// 注入用の接続関数。127.0.0.1 の平文 TCP へ接続し、connectVerifiedTarget と同じ形の成功結果を返す
function plainConnect(port) {
  return async () => {
    const socket = net.connect(port, "127.0.0.1");
    socket.on("error", () => {});
    await new Promise((r, j) => {
      socket.once("connect", r);
      socket.once("error", j);
    });
    return { ok: true, socket, address: "127.0.0.1" };
  };
}

// 常に接続失敗を返す注入用の接続関数（外部へは出ない）
const failingConnect = async () => ({
  ok: false,
  reason: "all_candidates_failed",
  detail: "test: 接続できません",
  failures: [],
});

// 待ち時間を記録し、実時間は待たない注入用の sleep
function recordingSleep(delays) {
  return async (ms) => {
    delays.push(ms);
  };
}

test("200 で成功し、1回の試行で終える", async () => {
  const srv = await startServer([OK_200]);
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
    });
    assert.equal(r.ok, true);
    assert.equal(r.status, 200);
    assert.equal(r.body.toString(), "ok");
    assert.equal(r.attempts, 1);
    assert.equal(r.redirect, undefined);
  } finally {
    await srv.close();
  }
});

test("429 の後に 200 で成功し、attempts は 2 になる", async () => {
  const srv = await startServer([R_429, OK_200]);
  const delays = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: recordingSleep(delays),
      now: () => 0,
      baseDelayMs: 10,
    });
    assert.equal(r.ok, true);
    assert.equal(r.status, 200);
    assert.equal(r.attempts, 2);
    assert.deepEqual(delays, [10]);
  } finally {
    await srv.close();
  }
});

test("503 が maxAttempts まで続き、retries_exhausted で終える", async () => {
  const srv = await startServer([R_503]);
  const delays = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: recordingSleep(delays),
      now: () => 0,
      maxAttempts: 3,
      baseDelayMs: 100,
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "retries_exhausted");
    assert.equal(r.attempts, 3);
    assert.equal(r.lastStatus, 503);
    assert.equal(srv.served(), 3);
  } finally {
    await srv.close();
  }
});

test("404 は http_error で、再試行せずに終える", async () => {
  const srv = await startServer([R_404]);
  const delays = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: recordingSleep(delays),
      now: () => 0,
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "http_error");
    assert.equal(r.attempts, 1);
    assert.equal(r.lastStatus, 404);
    assert.deepEqual(delays, []);
  } finally {
    await srv.close();
  }
});

test("接続失敗が続くと connect_failed で終える", async () => {
  const delays = [];
  const r = await fetchWithRetry(TARGET, GRANT, REQ, {
    connect: failingConnect,
    sleep: recordingSleep(delays),
    now: () => 0,
    maxAttempts: 2,
    baseDelayMs: 0,
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "connect_failed");
  assert.equal(r.attempts, 2);
  assert.equal(r.lastStatus, undefined);
  assert.match(r.detail, /all_candidates_failed/);
  assert.deepEqual(delays, [0]);
});

test("3xx は追わず、redirect と location を付けて成功として返す", async () => {
  const srv = await startServer([
    res("302 Found", "Location: https://example.test/next\r\n", ""),
  ]);
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
    });
    assert.equal(r.ok, true);
    assert.equal(r.status, 302);
    assert.equal(r.redirect, true);
    assert.equal(r.location, "https://example.test/next");
    assert.equal(r.attempts, 1);
    assert.equal(srv.served(), 1);
  } finally {
    await srv.close();
  }
});

test("sleep は decideRetry の delayMs（Retry-After を優先）で呼ばれる", async () => {
  // 1回目は Retry-After: 2（現在時刻 1000ms なので 2000ms 待つ）、2回目は指数バックオフ 100 * 2 = 200ms
  const srv = await startServer([
    res("429 Too Many Requests", "Retry-After: 2\r\n", "slow"),
    R_503,
    OK_200,
  ]);
  const delays = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: recordingSleep(delays),
      now: () => 1000,
      baseDelayMs: 100,
      maxAttempts: 3,
    });
    assert.equal(r.ok, true);
    assert.equal(r.attempts, 3);
    assert.deepEqual(delays, [2000, 200]);
  } finally {
    await srv.close();
  }
});

test("onAttempt は started と succeeded/failed の順に通知する", async () => {
  const srv = await startServer([R_503, OK_200]);
  const records = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 5,
      baseDelayMs: 1,
      maxAttempts: 3,
      onAttempt: (record) => records.push(record),
    });
    assert.equal(r.ok, true);
    assert.deepEqual(
      records.map((x) => [x.attempt, x.outcome]),
      [
        [1, "started"],
        [1, "failed"],
        [2, "started"],
        [2, "succeeded"],
      ]
    );
    assert.equal(records[1].reason, "status_503");
    assert.equal(records[0].startedAt, 5);
  } finally {
    await srv.close();
  }
});

test("不正な引数は例外で止まる（maxAttempts 0 は RangeError、1.5 は TypeError）", async () => {
  let connects = 0;
  const countingConnect = async (...args) => {
    connects += 1;
    return failingConnect(...args);
  };
  await assert.rejects(
    fetchWithRetry(TARGET, GRANT, REQ, { connect: countingConnect, maxAttempts: 0 }),
    RangeError
  );
  await assert.rejects(
    fetchWithRetry(TARGET, GRANT, REQ, { connect: countingConnect, maxAttempts: 1.5 }),
    TypeError
  );
  await assert.rejects(
    fetchWithRetry(TARGET, GRANT, REQ, { connect: countingConnect, now: "x" }),
    TypeError
  );
  await assert.rejects(
    fetchWithRetry(TARGET, GRANT, REQ, { connect: countingConnect, sleep: 1 }),
    TypeError
  );
  assert.equal(connects, 0);
});

test("invalid_request は再試行せず、1回の試行で invalid_request として終える", async () => {
  // path に空白を含むため exchangeHttpGet が invalid_request を返す（応答は受けない）
  const srv = await startServer([OK_200]);
  const delays = [];
  const records = [];
  try {
    const r = await fetchWithRetry(TARGET, GRANT, { host: "example.test", path: "/a b" }, {
      connect: plainConnect(srv.port),
      sleep: recordingSleep(delays),
      now: () => 0,
      maxAttempts: 3,
      onAttempt: (record) => records.push(record),
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_request");
    assert.equal(r.attempts, 1);
    assert.deepEqual(delays, []);
    assert.equal(srv.served(), 0);
    assert.deepEqual(
      records.map((x) => [x.attempt, x.outcome, x.reason]),
      [
        [1, "started", undefined],
        [1, "failed", "invalid_request"],
      ]
    );
  } finally {
    await srv.close();
  }
});
