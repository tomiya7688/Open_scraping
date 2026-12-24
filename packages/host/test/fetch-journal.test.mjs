import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { ExecutionJournal } from "@open-scraping/core";
import { fetchWithRetry } from "../dist/fetch-once.js";
import { journalingObserver } from "../dist/fetch-journal.js";

// 接続先（実際には接続しない。注入した接続関数が使われる）
const TARGET = { scheme: "https", hostname: "example.test", port: 443, href: "https://example.test/" };
const GRANT = {};
const REQ = { host: "example.test", path: "/" };

// 応答の組み立て（Connection: close の平文 HTTP/1.1）
const res = (line, body = "") => `HTTP/1.1 ${line}\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
const OK_200 = res("200 OK", "ok");
const R_503 = res("503 Service Unavailable", "busy");
const R_404 = res("404 Not Found", "nope");

// 127.0.0.1 の平文 TCP サーバーを立てる。接続ごとに replies の次の応答を返す。外部へは出ない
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

// ジャーナルの snapshot を「ノードID:種類」の列にする
const kinds = (journal) => journal.snapshot().map((e) => `${e.node_id}:${e.kind}`);

test("200 の成功は started の後に completed を記録し、出力は status と attempts だけ", async () => {
  const srv = await startServer([OK_200]);
  const journal = new ExecutionJournal(() => 1);
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
      onAttempt: journalingObserver(journal, "fetch"),
    });
    assert.equal(r.ok, true);
    assert.deepEqual(kinds(journal), ["fetch:started", "fetch:completed"]);
    const done = journal.snapshot()[1];
    assert.deepEqual(done.output, { status: 200, attempts: 1 });
    assert.equal(done.output.body, undefined);
  } finally {
    await srv.close();
  }
});

test("503 の後に 200 で成功しても、ノードとしては started と completed の順に残る", async () => {
  const srv = await startServer([R_503, OK_200]);
  const journal = new ExecutionJournal(() => 1);
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
      baseDelayMs: 1,
      maxAttempts: 3,
      onAttempt: journalingObserver(journal, "fetch"),
    });
    assert.equal(r.ok, true);
    assert.deepEqual(kinds(journal), ["fetch:started", "fetch:completed"]);
    assert.deepEqual(journal.snapshot()[1].output, { status: 200, attempts: 2 });
  } finally {
    await srv.close();
  }
});

test("404 の恒久失敗は started の後に failed を記録する", async () => {
  const srv = await startServer([R_404]);
  const journal = new ExecutionJournal(() => 1);
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
      onAttempt: journalingObserver(journal, "fetch"),
    });
    assert.equal(r.reason, "http_error");
    assert.deepEqual(kinds(journal), ["fetch:started", "fetch:failed"]);
  } finally {
    await srv.close();
  }
});

test("接続失敗が続く場合も、最後の失敗だけを failed として記録する", async () => {
  const journal = new ExecutionJournal(() => 1);
  const r = await fetchWithRetry(TARGET, GRANT, REQ, {
    connect: failingConnect,
    sleep: async () => {},
    now: () => 0,
    maxAttempts: 2,
    baseDelayMs: 0,
    onAttempt: journalingObserver(journal, "fetch"),
  });
  assert.equal(r.reason, "connect_failed");
  assert.deepEqual(kinds(journal), ["fetch:started", "fetch:failed"]);
});

test("ジャーナルが拒否しても例外にならず、取得の結果はそのまま返る", async () => {
  const srv = await startServer([OK_200]);
  const journal = new ExecutionJournal(() => 1);
  // 同じノードを先に開始しておくと、observer の started は already_started で拒否される
  journal.append("started", "fetch");
  try {
    const r = await fetchWithRetry(TARGET, GRANT, REQ, {
      connect: plainConnect(srv.port),
      sleep: async () => {},
      now: () => 0,
      onAttempt: journalingObserver(journal, "fetch"),
    });
    assert.equal(r.ok, true);
    assert.equal(r.status, 200);
    // 拒否された記録は残らず、完了の記録は受け付けられる
    assert.deepEqual(kinds(journal), ["fetch:started", "fetch:completed"]);
  } finally {
    await srv.close();
  }
});
