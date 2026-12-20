import assert from "node:assert/strict";
import test from "node:test";

import { buildTlsConnectOptions, verifyPeerIdentity } from "../dist/index.js";

const cert = (san) => ({ subject: { CN: "other" }, subjectaltname: san });

test("正しいオプションを返す", () => {
  const r = buildTlsConnectOptions({ host: "example.com", port: 443, resolvedAddress: "93.184.216.34" });
  assert.equal(r.ok, true);
  assert.equal(r.options.servername, "example.com");
  assert.equal(r.options.rejectUnauthorized, true);
  assert.equal(r.options.host, "93.184.216.34");
  assert.equal(typeof r.options.checkServerIdentity, "function");
  assert.equal(r.options.checkServerIdentity("93.184.216.34", cert("DNS:example.com")), undefined);
  assert.ok(r.options.checkServerIdentity("93.184.216.34", cert("DNS:evil.test")) instanceof Error);
});

test("IPのホストではservernameを設定しない", () => {
  const r = buildTlsConnectOptions({ host: "203.0.113.5", port: 443, resolvedAddress: "203.0.113.5" });
  assert.equal(r.ok, true);
  assert.equal("servername" in r.options, false);
});

test("不正な入力は拒否", () => {
  assert.equal(buildTlsConnectOptions({ host: "a.com", port: 0, resolvedAddress: "1.2.3.4" }).ok, false);
  assert.equal(buildTlsConnectOptions({ host: "a.com", port: 65536, resolvedAddress: "1.2.3.4" }).ok, false);
  assert.equal(buildTlsConnectOptions({ host: "", port: 443, resolvedAddress: "1.2.3.4" }).reason, "invalid_host");
  assert.equal(buildTlsConnectOptions({ host: "a.com", port: 443, resolvedAddress: "nope" }).reason, "invalid_address");
});

test("verifyPeerIdentityは一致を通し不一致を拒否", () => {
  assert.deepEqual(verifyPeerIdentity("example.com", cert("DNS:example.com")), { ok: true });
  const r = verifyPeerIdentity("example.com", cert("DNS:evil.test"));
  assert.equal(r.ok, false);
  assert.ok(r.reason.length > 0);
});
