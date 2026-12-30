import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import tls from "node:tls";

import { connectVerifiedTarget } from "../dist/index.js";

// 自己署名証明書を作る。openssl が無ければ null を返す。
function makeCert(dir) {
  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"),
      "-days", "1", "-subj", "/CN=localhost",
      "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"
    ], { stdio: "ignore" });
    return { key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) };
  } catch {
    return null;
  }
}

const dir = mkdtempSync(join(tmpdir(), "verified-egress-"));
const pems = makeCert(dir);
const skip = pems === null ? "openssl が利用できないため skip" : false;

// 名前解決を注入する。どのホスト名も 127.0.0.1 に解決する（外部ネットワークへは出ない）
const lookupLoopback = async () => [{ address: "127.0.0.1", family: 4 }];

async function withServer(fn) {
  const server = tls.createServer({ key: pems.key, cert: pems.cert }, (s) => s.on("error", () => {}));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

// 正規化済みの接続先を作る
function targetFor(hostname, port) {
  return { scheme: "https", hostname, port, href: `https://${hostname}:${port}/` };
}

test.after(() => rmSync(dir, { recursive: true, force: true }));

test("許可された CIDR で、証明書が一致すれば接続できる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTarget(
      targetFor("localhost", port),
      { allowedCidrs: ["127.0.0.1/32"] },
      { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    );
    try {
      assert.equal(r.ok, true);
      if (r.ok) assert.equal(r.address, "127.0.0.1");
    } finally {
      if (r.ok) r.socket.destroy();
    }
  });
});

test("allowedCidrs が空なら許可外として ok:false になる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTarget(
      targetFor("localhost", port),
      { allowedCidrs: [] },
      { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, "no_eligible_address");
  });
});

test("別の CIDR のみ許可した場合は ok:false になる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTarget(
      targetFor("localhost", port),
      { allowedCidrs: ["10.0.0.0/8"] },
      { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    );
    assert.equal(r.ok, false);
  });
});

test("証明書の名前が一致しない接続先は ok:false になる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTarget(
      targetFor("example.invalid", port),
      { allowedCidrs: ["127.0.0.1/32"] },
      { lookup: lookupLoopback, ca: pems.cert, timeoutMs: 3000 }
    );
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.reason, "all_candidates_failed");
      assert.equal(r.failures.length, 1);
      assert.equal(r.failures[0].address, "127.0.0.1");
    }
  });
});
