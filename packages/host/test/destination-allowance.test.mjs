import assert from "node:assert/strict";
import test from "node:test";

import { findAllowance, registerAllowance } from "../dist/index.js";

const NOW = 1_000_000;
const HOUR = 3600_000;
const entry = (o = {}) => ({ hostname: "Example.com", expiresAtMs: NOW + HOUR, ports: [443], schemes: ["https"], ...o });

test("期限内で範囲一致なら許可、期限切れは拒否", () => {
  const r = registerAllowance([], entry(), NOW);
  assert.equal(r.ok, true);
  assert.ok(findAllowance(r.allowances, "example.com", 443, "https", NOW + 1));
  assert.equal(findAllowance(r.allowances, "example.com", 443, "https", NOW + HOUR), null);
});

test("範囲外のポート・スキーム・ホストは拒否", () => {
  const r = registerAllowance([], entry(), NOW);
  assert.equal(findAllowance(r.allowances, "example.com", 80, "https", NOW), null);
  assert.equal(findAllowance(r.allowances, "example.com", 443, "http", NOW), null);
  assert.equal(findAllowance(r.allowances, "a.example.com", 443, "https", NOW), null);
});

test("ワイルドカードは拒否", () => {
  assert.equal(registerAllowance([], entry({ hostname: "*.example.com" }), NOW).ok, false);
});

test("登録上限を超えると拒否", () => {
  const cur = [{ ...entry({ hostname: "a.test" }), hostname: "a.test" }];
  assert.equal(registerAllowance(cur, entry({ hostname: "b.test" }), NOW, 1).reason, "allowance_limit");
  assert.equal(registerAllowance(cur, entry({ hostname: "a.test" }), NOW, 1).ok, true);
});

test("期限は24時間以内に限る", () => {
  assert.equal(registerAllowance([], entry({ expiresAtMs: NOW + 24 * HOUR }), NOW).ok, true);
  assert.equal(registerAllowance([], entry({ expiresAtMs: NOW + 24 * HOUR + 1 }), NOW).reason, "expiry_too_long");
  assert.equal(registerAllowance([], entry({ expiresAtMs: NOW }), NOW).ok, false);
});
