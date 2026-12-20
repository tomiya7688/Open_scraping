import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import tls from "node:tls";

import { connectVerifiedTls } from "../dist/index.js";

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

const dir = mkdtempSync(join(tmpdir(), "tls-connect-"));
const pems = makeCert(dir);
const skip = pems === null ? "openssl が利用できないため skip" : false;

async function withServer(fn) {
  const server = tls.createServer({ key: pems.key, cert: pems.cert }, (s) => s.on("error", () => {}));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test.after(() => rmSync(dir, { recursive: true, force: true }));

test("一致するホスト名なら接続できる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTls({ host: "localhost", port, resolvedAddress: "127.0.0.1" }, { ca: pems.cert });
    try {
      assert.equal(r.ok, true);
    } finally {
      if (r.ok) r.socket.destroy();
    }
  });
});

test("証明書に合わないホスト名は照合エラーになる", { skip }, async () => {
  await withServer(async (port) => {
    const r = await connectVerifiedTls({ host: "example.invalid", port, resolvedAddress: "127.0.0.1" }, { ca: pems.cert });
    assert.equal(r.ok, false);
    assert.match(r.reason, /./);
  });
});

test("listen していないポートは失敗する", { skip }, async () => {
  const tmp = createNetServer();
  await new Promise((r) => tmp.listen(0, "127.0.0.1", r));
  const port = tmp.address().port;
  await new Promise((r) => tmp.close(r));
  const r = await connectVerifiedTls({ host: "localhost", port, resolvedAddress: "127.0.0.1" }, { ca: pems.cert, timeoutMs: 3000 });
  assert.equal(r.ok, false);
});
