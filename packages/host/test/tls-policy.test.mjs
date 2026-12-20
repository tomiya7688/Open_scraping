import assert from "node:assert/strict";
import test from "node:test";

import { evaluateTlsOptions } from "../dist/index.js";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUAAAA\n-----END CERTIFICATE-----";

test("既定は検証有効・TLS1.2で通る", () => {
  const r = evaluateTlsOptions({});
  assert.equal(r.ok, true);
  assert.deepEqual(r.options, { rejectUnauthorized: true, minVersion: "TLSv1.2", ca: [] });
  assert.deepEqual(r.warnings, []);
});

test("検証無効化は拒否", () => {
  assert.equal(evaluateTlsOptions({ rejectUnauthorized: false }).reason, "verification_disabled");
  assert.equal(evaluateTlsOptions({ env: { NODE_TLS_REJECT_UNAUTHORIZED: "0" } }).reason, "verification_disabled");
  assert.equal(evaluateTlsOptions({ checkServerIdentity: () => undefined }).reason, "custom_verifier_forbidden");
});

test("TLS1.2未満は拒否、1.3は通る", () => {
  assert.equal(evaluateTlsOptions({ minVersion: "TLSv1.1" }).reason, "tls_version_too_low");
  assert.equal(evaluateTlsOptions({ minVersion: "TLSv1" }).reason, "tls_version_unknown");
  assert.equal(evaluateTlsOptions({ minVersion: "TLSv1.3" }).options.minVersion, "TLSv1.3");
});

test("独自CAはPEM検査し警告付きで通す", () => {
  const r = evaluateTlsOptions({ ca: PEM });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.equal(evaluateTlsOptions({ ca: "garbage" }).reason, "invalid_ca_pem");
});
