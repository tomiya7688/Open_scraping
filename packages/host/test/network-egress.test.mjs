import assert from "node:assert/strict";
import { createServer } from "node:net";
import test from "node:test";

import { connectPinned, connectTarget, resolveEligibleAddresses } from "../dist/index.js";

// ローカル試験サーバーを起動する
async function startServer() {
  const server = createServer((s) => s.end());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return server;
}

const mkTarget = (port) => ({ scheme: "http", hostname: "example.test", port, href: `http://example.test:${port}/` });

test("非公開のみでgrantが無ければ拒否する", async () => {
  const lookup = async () => [{ address: "127.0.0.1", family: 4 }];
  const r = await resolveEligibleAddresses(mkTarget(1), {}, { lookup });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "no_eligible_address");
});

test("grantで127.0.0.0/8を許可すると接続できる", async () => {
  const server = await startServer();
  try {
    const lookup = async () => [{ address: "127.0.0.1", family: 4 }];
    const r = await connectTarget(mkTarget(server.address().port), { allowedCidrs: ["127.0.0.0/8"] }, { lookup });
    assert.equal(r.ok, true);
    assert.equal(r.address, "127.0.0.1");
    r.socket.destroy();
  } finally {
    server.close();
  }
});

test("許可内の候補だけに接続し、DNSは1回だけ呼ぶ", async () => {
  const server = await startServer();
  let calls = 0;
  try {
    const lookup = async () => {
      calls += 1;
      return [
        { address: "10.255.255.1", family: 4 },
        { address: "127.0.0.1", family: 4 }
      ];
    };
    const r = await connectTarget(mkTarget(server.address().port), { allowedCidrs: ["127.0.0.0/8"] }, { lookup });
    assert.equal(r.ok, true);
    assert.equal(r.address, "127.0.0.1");
    assert.equal(calls, 1);
    r.socket.destroy();
  } finally {
    server.close();
  }
});

test("remoteAddress不一致は失敗になる", async () => {
  const server = await startServer();
  try {
    const r = await connectPinned(mkTarget(server.address().port), "127.0.0.1", { verifyRemote: () => false });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "remote_mismatch");
  } finally {
    server.close();
  }
});

test("全候補失敗でも例外にならず理由を返す", async () => {
  const server = await startServer();
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  const lookup = async () => [{ address: "127.0.0.1", family: 4 }];
  const r = await connectTarget(mkTarget(port), { allowedCidrs: ["127.0.0.0/8"] }, { lookup, timeoutMs: 2000 });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0].reason, "connect_failed");
  assert.match(r.detail, /127\.0\.0\.1/);
});
