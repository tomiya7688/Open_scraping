import assert from "node:assert/strict";
import test from "node:test";
import { authorizeRedirectHop } from "../dist/redirect-policy.js";

const base = { from: "https://a.example/x", location: "https://b.example:8443/y", hopIndex: 0, deadlineMs: 10_000, nowMs: 1000, grantedOrigins: ["https://a.example"], visited: [] };
const allow = { hostname: "b.example", expiresAtMs: 5000, ports: [8443], schemes: ["https"] };

test("期限内の許可で通る", () => {
  assert.equal(authorizeRedirectHop({ ...base, allowances: [allow] }).ok, true);
});
test("期限切れは拒否", () => {
  const r = authorizeRedirectHop({ ...base, nowMs: 5000, allowances: [allow] });
  assert.deepEqual(r, { ok: false, reason: "origin_not_granted" });
});
test("未指定は従来どおり", () => {
  assert.deepEqual(authorizeRedirectHop(base), { ok: false, reason: "origin_not_granted" });
});
test("範囲外のポートは拒否", () => {
  const r = authorizeRedirectHop({ ...base, allowances: [{ ...allow, ports: [443] }] });
  assert.equal(r.ok, false);
});
