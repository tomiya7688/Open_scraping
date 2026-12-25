import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { exchangeHttpGet } from "../dist/index.js";

/*
{
  "責務": "127.0.0.1 の一時サーバーを立て、接続された相手の socket で試験を行う",
  "処理": "サーバーを listen し、接続された socket を onConn に渡す。クライアント socket を作って fn に渡し、終わったらクライアントとサーバー側の全 socket を閉じてサーバーを止める",
  "引数": "onConn: (serverSocket) => void（サーバー側の動作）。fn: (clientSocket) => Promise（試験本体）",
  "戻り値": "fn の戻り値",
  "副作用": "127.0.0.1 にサーバーを一時的に開く。終了時に必ず閉じる（外部へは出ない）",
  "エラー": "fn が投げた例外はそのまま伝える。後始末は finally で必ず行う"
}
*/
async function withServer(onConn, fn) {
  const sockets = new Set();
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
    s.on("close", () => sockets.delete(s));
    onConn(s);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const client = net.connect(server.address().port, "127.0.0.1");
  client.on("error", () => {});
  await new Promise((r) => client.once("connect", r));
  try {
    return await fn(client);
  } finally {
    client.destroy();
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
}

/*
{
  "責務": "要求の受信（空行まで）を待ってから応答を返すサーバー動作を作る",
  "処理": "受信データを溜め、\\r\\n\\r\\n を含んだら reply(socket) を一度呼ぶ",
  "引数": "reply: (serverSocket) => void（応答を書く動作）",
  "戻り値": "onConn に渡せる関数",
  "副作用": "socket の data リスナーを付ける",
  "エラー": "なし"
}
*/
function respondAfterRequest(reply) {
  return (s) => {
    let got = "";
    let replied = false;
    s.on("data", (d) => {
      got += d.toString("latin1");
      if (!replied && got.includes("\r\n\r\n")) {
        replied = true;
        reply(s);
      }
    });
  };
}

const OK_REQ = { host: "example.test" };

// 失敗として返ってきたことを確かめる共通の検査（例外ではなく ok:false の形であること）
function assertFailure(r, reasons, label) {
  assert.equal(r.ok, false, label);
  assert.ok(reasons.includes(r.reason), `${label}: reason=${r.reason} detail=${r.detail}`);
}

test("応答ヘッダが 1000 個あり上限を超えたら header_too_large で止まる", async () => {
  const headers = [];
  for (let i = 0; i < 1000; i++) headers.push(`X-Flood-${i}: ${"v".repeat(100)}`);
  const started = Date.now();
  const r = await withServer(
    respondAfterRequest((s) => s.write(`HTTP/1.1 200 OK\r\n${headers.join("\r\n")}\r\nContent-Length: 0\r\n\r\n`)),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 3000 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "header_too_large", r.detail);
  assert.ok(Date.now() - started < 2500, "上限超過後に読み続けていないこと");
});

test("Content-Length が数字でない・負数・2^53 超の時は例外ではなく失敗で返る", async () => {
  const cases = [
    ["abc", ["malformed_response"]],
    ["-1", ["malformed_response"]],
    ["+5", ["malformed_response"]],
    ["9007199254740993", ["body_too_large"]],
    ["99999999999999999999999999", ["body_too_large"]],
  ];
  for (const [value, reasons] of cases) {
    const r = await withServer(
      respondAfterRequest((s) => s.write(`HTTP/1.1 200 OK\r\nContent-Length: ${value}\r\n\r\n`)),
      (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
    );
    assertFailure(r, reasons, `Content-Length: ${value}`);
  }
});

test("chunk の大きさ行が16進として不正（zz）なら失敗で返り、読み続けない", async () => {
  const started = Date.now();
  const r = await withServer(
    respondAfterRequest((s) => {
      // 不正な大きさ行の後も、サーバーは接続を開いたままデータを送り続けない（閉じずに待つ）
      s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n");
    }),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "malformed_response", r.detail);
  assert.ok(Date.now() - started < 1500, "不正な大きさ行で即座に止まること");
});

test("本文が途中で切れたら（chunked の途中・Content-Length の途中）socket_error で返る", async () => {
  // chunked: 大きさ行の後で切れる（最後の 0 chunk が届かない）
  const chunked = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n5\r\nxy");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
  );
  assert.equal(chunked.ok, false);
  assert.equal(chunked.reason, "socket_error", chunked.detail);

  // Content-Length: 宣言した 10 バイトのうち 3 バイトで切れる
  const sized = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
  );
  assert.equal(sized.ok, false);
  assert.equal(sized.reason, "socket_error", sized.detail);

  // ヘッダ途中（Content-Length の値の途中）で切れる
  const headerCut = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\nContent-Len");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
  );
  assert.equal(headerCut.ok, false);
  assert.equal(headerCut.reason, "socket_error", headerCut.detail);
});

test("ヘッダ名に CR・LF を含む要求は invalid_request で拒否される（既存挙動の確認）", async () => {
  const bad = [
    { host: "example.test", headers: { "X\r\nInjected": "1" } },
    { host: "example.test", headers: { "X-A\nB": "1" } },
    { host: "example.test", headers: { "X-A\rB": "1" } },
  ];
  for (const req of bad) {
    const r = await withServer(() => {}, (c) => exchangeHttpGet(c, req));
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_request", r.detail);
  }
});

test("サーバーが応答せず接続を開いたままなら timeoutMs で timeout", async () => {
  const started = Date.now();
  const r = await withServer(
    respondAfterRequest(() => {}),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 150 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "timeout", r.detail);
  assert.ok(Date.now() - started < 2000);
});

test("サーバーが応答せず閉じた時は timeout ではなく socket_error で返る（既存挙動の確認）", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.end()),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 2000 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "socket_error", r.detail);
});
