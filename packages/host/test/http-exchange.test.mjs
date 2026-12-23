import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { exchangeHttpGet } from "../dist/index.js";

// 127.0.0.1 の平文 TCP サーバーを立て、接続された socket を onConn に渡す。
// fn には接続済みのクライアント socket を渡す。試験後にサーバーと全 socket を閉じる（外部へは出ない）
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

// 要求の受信を待ってから応答を返すサーバー動作を作る
function respondAfterRequest(reply) {
  return (s) => {
    let got = "";
    s.on("data", (d) => {
      got += d.toString("latin1");
      if (got.includes("\r\n\r\n")) reply(s);
    });
  };
}

const OK_REQ = { host: "example.test" };

test("Content-Length の応答を読み、要求の形式と固定ヘッダを確かめる", async () => {
  let seen = "";
  const r = await withServer(
    (s) => {
      let got = "";
      s.on("data", (d) => {
        got += d.toString("latin1");
        if (got.includes("\r\n\r\n")) {
          seen = got;
          s.write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nX-A: 1\r\nx-a: 2\r\n\r\nhello");
        }
      });
    },
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
  assert.equal(r.body.toString(), "hello");
  assert.equal(r.headers["x-a"], "2");
  assert.equal(seen, "GET / HTTP/1.1\r\nHost: example.test\r\nConnection: close\r\n\r\n");
});

test("chunked の応答を連結して読む", async () => {
  const r = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n4;ext=1\r\ndefg\r\n0\r\n\r\n");
    }),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, true);
  assert.equal(r.body.toString(), "abcdefg");
});

test("追加ヘッダを送り、Host と Connection は呼び出し側から上書きできない", async () => {
  let seen = "";
  const r = await withServer(
    (s) => {
      let got = "";
      s.on("data", (d) => {
        got += d.toString("latin1");
        if (got.includes("\r\n\r\n")) {
          seen = got;
          s.write("HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n");
        }
      });
    },
    (c) =>
      exchangeHttpGet(
        c,
        { host: "example.test", path: "/a?b=1", headers: { "X-Test": "yes", Host: "evil.test", connection: "keep-alive" } }
      )
  );
  assert.equal(r.ok, true);
  assert.equal(r.status, 204);
  assert.equal(
    seen,
    "GET /a?b=1 HTTP/1.1\r\nHost: example.test\r\nConnection: close\r\nX-Test: yes\r\n\r\n"
  );
});

test("Content-Length がなければ接続が閉じるまで本文を読む", async () => {
  const r = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\n\r\npart1-");
      s.end("part2");
    }),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, true);
  assert.equal(r.body.toString(), "part1-part2");
});

test("Content-Length の本文が上限を超えたら body_too_large", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n0123456789")),
    (c) => exchangeHttpGet(c, OK_REQ, { maxBodyBytes: 4 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "body_too_large");
});

test("chunked の本文が上限を超えたら body_too_large", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\na\r\n0123456789\r\n0\r\n\r\n")),
    (c) => exchangeHttpGet(c, OK_REQ, { maxBodyBytes: 4 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "body_too_large");
});

test("接続が閉じるまで読む本文が上限を超えたら body_too_large", async () => {
  const r = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\n\r\n0123456789");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ, { maxBodyBytes: 4 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "body_too_large");
});

test("ヘッダが maxHeaderBytes を超えたら header_too_large", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nX-Long: " + "a".repeat(300))),
    (c) => exchangeHttpGet(c, OK_REQ, { maxHeaderBytes: 128 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "header_too_large");
});

test("ステータス行が3桁の数字でなければ malformed_response", async () => {
  for (const line of ["HTTP/1.1 OK", "HTTP/1.1 20X Bad", "HTTP/1.1 2000 Long", "HTTP/2 200 OK"]) {
    const r = await withServer(
      respondAfterRequest((s) => s.write(`${line}\r\nContent-Length: 0\r\n\r\n`)),
      (c) => exchangeHttpGet(c, OK_REQ)
    );
    assert.equal(r.ok, false, line);
    assert.equal(r.reason, "malformed_response", line);
  }
});

test("不正な chunk の大きさ行は malformed_response", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\nabc\r\n0\r\n\r\n")),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "malformed_response");
});

test("Content-Length が数字でなければ malformed_response", async () => {
  const r = await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nContent-Length: abc\r\n\r\n")),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "malformed_response");
});

test("本文の途中で切断したら socket_error", async () => {
  const r = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "socket_error");
});

test("ヘッダの途中で切断したら socket_error", async () => {
  const r = await withServer(
    respondAfterRequest((s) => {
      s.write("HTTP/1.1 200");
      s.end();
    }),
    (c) => exchangeHttpGet(c, OK_REQ)
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "socket_error");
});

test("応答が来なければ timeoutMs で timeout", async () => {
  const started = Date.now();
  const r = await withServer(
    respondAfterRequest(() => {}),
    (c) => exchangeHttpGet(c, OK_REQ, { timeoutMs: 100 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "timeout");
  assert.ok(Date.now() - started < 3000);
});

test("path に CRLF を含めるとヘッダ注入として invalid_request", async () => {
  const r = await withServer(
    () => {},
    (c) => exchangeHttpGet(c, { host: "example.test", path: "/a\r\nX-Injected: 1" })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid_request");
});

test("header の値に CRLF を含めると invalid_request", async () => {
  const r = await withServer(
    () => {},
    (c) => exchangeHttpGet(c, { host: "example.test", headers: { "X-A": "1\r\nInjected: 2" } })
  );
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid_request");
});

test("ヘッダ名に不正な文字や非 ASCII の値を含めると invalid_request", async () => {
  const bad = [
    { host: "example.test", headers: { "X\r\nA": "1" } },
    { host: "example.test", headers: { "X-A": "é" } },
    { host: "example.test", headers: { "X A": "1" } },
  ];
  for (const req of bad) {
    const r = await withServer(() => {}, (c) => exchangeHttpGet(c, req));
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_request");
  }
});

test("host が空や不正なら invalid_request", async () => {
  for (const req of [{ host: "" }, { host: "a b" }, { host: "x\r\ny" }]) {
    const r = await withServer(() => {}, (c) => exchangeHttpGet(c, req));
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_request");
  }
});

test("path が / で始まらなければ TypeError", async () => {
  await withServer(
    () => {},
    (c) =>
      assert.rejects(() => exchangeHttpGet(c, { host: "example.test", path: "index" }), TypeError)
  );
});

test("負の maxBodyBytes や整数でない timeoutMs は RangeError", async () => {
  await withServer(
    () => {},
    (c) =>
      assert.rejects(() => exchangeHttpGet(c, OK_REQ, { maxBodyBytes: -1 }), RangeError)
  );
  await withServer(
    () => {},
    (c) =>
      assert.rejects(() => exchangeHttpGet(c, OK_REQ, { timeoutMs: 1.5 }), RangeError)
  );
});

test("成功でも失敗でも socket を閉じる", async () => {
  let client;
  await withServer(
    respondAfterRequest((s) => s.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok")),
    async (c) => {
      client = c;
      const r = await exchangeHttpGet(c, OK_REQ);
      assert.equal(r.ok, true);
      assert.equal(client.destroyed, true);
    }
  );
  await withServer(
    () => {},
    async (c) => {
      const r = await exchangeHttpGet(c, { host: "" });
      assert.equal(r.ok, false);
      assert.equal(c.destroyed, true);
    }
  );
});
