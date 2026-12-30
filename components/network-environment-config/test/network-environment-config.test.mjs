import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { validateComponentManifest } from "../../../packages/contracts/dist/index.js";
import { normalizeNetworkConfig } from "../network-environment-config.mjs";

// テスト用の PEM 証明書（ダミーの Base64 本文）
const PEM = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUTESTDUMMYDATA0123456789\n-----END CERTIFICATE-----";

test("manifest は標準契約で ok になる", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  const check = validateComponentManifest(manifest);
  assert.equal(check.ok, true, JSON.stringify(check.diagnostics));
  assert.equal(manifest.permissions.length, 0);
  assert.equal(manifest.contracts[0].operations[0].name, "normalize_network_config");
});

test("proxy の正常な URL と no_proxy を正規化する", () => {
  const r = normalizeNetworkConfig({
    proxy: { url: "http://proxy.example:8080", no_proxy: [" localhost ", "*.internal"] }
  });
  assert.equal(r.ok, true);
  assert.equal(r.normalized.proxy.url, "http://proxy.example:8080/");
  assert.deepEqual(r.normalized.proxy.no_proxy, ["localhost", "*.internal"]);
  assert.equal(r.normalized.type, "open-scraping.network-environment-config/v1");
  assert.deepEqual(r.warnings, []);
});

test("認証情報を含む proxy URL は出力から除かれ、secret_ref に分離される", () => {
  const r = normalizeNetworkConfig({
    proxy: { url: "https://alice:hunter2@proxy.example:3128", secret_ref: "corp-proxy" }
  });
  assert.equal(r.ok, true);
  assert.equal(r.normalized.proxy.url, "https://proxy.example:3128/");
  assert.equal(r.normalized.proxy.secret_ref, "corp-proxy");
  assert.equal(JSON.stringify(r).includes("hunter2"), false);
  assert.equal(JSON.stringify(r).includes("alice"), false);
  assert.equal(r.warnings[0].code, "PROXY_CREDENTIALS_MASKED");
});

test("認証情報を含む proxy URL に secret_ref が無ければ失敗する", () => {
  const r = normalizeNetworkConfig({ proxy: { url: "http://bob:pw@proxy.example:8080" } });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "PROXY_SECRET_REF_REQUIRED");
  assert.equal(JSON.stringify(r).includes("pw@"), false);
});

test("http と https 以外の proxy URL は失敗する", () => {
  for (const url of ["socks5://proxy.example:1080", "ftp://proxy.example", "proxy.example:8080", "not a url", " "]) {
    const r = normalizeNetworkConfig({ proxy: { url } });
    assert.equal(r.ok, false, url);
    assert.equal(r.reason, "PROXY_URL_INVALID", url);
  }
});

test("no_proxy が配列でない、または空要素を含むと失敗する", () => {
  assert.equal(normalizeNetworkConfig({ proxy: { url: "http://p.test", no_proxy: "localhost" } }).reason, "NO_PROXY_INVALID");
  assert.equal(normalizeNetworkConfig({ proxy: { url: "http://p.test", no_proxy: ["  "] } }).reason, "NO_PROXY_INVALID");
  assert.equal(normalizeNetworkConfig({ proxy: { url: "http://p.test", no_proxy: [42] } }).reason, "NO_PROXY_INVALID");
});

test("TLS 検証を無効化する指定は必ず失敗する", () => {
  const cases = [
    { proxy: { url: "http://p.test", reject_unauthorized: false } },
    { proxy: { url: "http://p.test" }, custom_ca: { certificates: [PEM], reject_unauthorized: false } },
    { proxy: { url: "http://p.test" }, insecure: true },
    { mtls: { cert_ref: "c", key_ref: "k", rejectUnauthorized: false } },
    { custom_ca: { certificates: [PEM] }, tls: { verify: false } },
    { custom_ca: { certificates: [PEM] }, options: { insecureSkipVerify: true } }
  ];
  for (const config of cases) {
    const r = normalizeNetworkConfig(config);
    assert.equal(r.ok, false, JSON.stringify(config));
    assert.equal(r.reason, "TLS_VERIFICATION_DISABLED", JSON.stringify(config));
  }
});

test("custom_ca は PEM 証明書の配列を受け付け、正規化する", () => {
  const r = normalizeNetworkConfig({ custom_ca: { certificates: ["  " + PEM + "  "] } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.normalized.custom_ca.certificates, [PEM + "\n"]);
});

test("PEM でない custom_ca は失敗する", () => {
  const cases = [
    ["plain text"],
    ["-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----"],
    ["-----BEGIN CERTIFICATE-----\nAAAA"],
    ["-----BEGIN CERTIFICATE-----\nnot base64 !!\n-----END CERTIFICATE-----"],
    [42]
  ];
  for (const certificates of cases) {
    const r = normalizeNetworkConfig({ custom_ca: { certificates } });
    assert.equal(r.ok, false, JSON.stringify(certificates));
    assert.equal(r.reason, "CUSTOM_CA_NOT_PEM", JSON.stringify(certificates));
  }
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: [] } }).reason, "CUSTOM_CA_INVALID");
});

test("mtls は参照名のみ受け付ける", () => {
  const r = normalizeNetworkConfig({ mtls: { cert_ref: "client-cert", key_ref: "client-key" } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.normalized.mtls, { cert_ref: "client-cert", key_ref: "client-key" });
});

test("mtls に実体の値や不正な参照名が含まれると失敗する", () => {
  const pemKey = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----";
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: PEM, key_ref: "k" } }).reason, "CREDENTIAL_VALUE_NOT_ALLOWED");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c", key_ref: pemKey } }).reason, "CREDENTIAL_VALUE_NOT_ALLOWED");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "/etc/ssl/client.pem", key_ref: "k" } }).reason, "REF_NAME_INVALID");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c" } }).reason, "MTLS_INVALID");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c", key_ref: "k", cert: PEM } }).reason, "CREDENTIAL_VALUE_NOT_ALLOWED");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c", key_ref: "k", extra: 1 } }).reason, "UNKNOWN_FIELD");
});

test("資格情報の直接値を示すキーは失敗する", () => {
  const cases = [
    { proxy: { url: "http://p.test", password: "x" } },
    { proxy: { url: "http://p.test" }, token: "abc" },
    { mtls: { cert_ref: "c", key_ref: "k", private_key: "x" } }
  ];
  for (const config of cases) {
    const r = normalizeNetworkConfig(config);
    assert.equal(r.ok, false, JSON.stringify(config));
    assert.equal(r.reason, "CREDENTIAL_VALUE_NOT_ALLOWED", JSON.stringify(config));
  }
});

test("未知のトップレベルフィールドは失敗する", () => {
  const r = normalizeNetworkConfig({ proxy: { url: "http://p.test" }, extra: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "UNKNOWN_FIELD");
});

test("config がオブジェクトでなければ失敗する", () => {
  for (const config of [undefined, null, "x", [], 1]) {
    const r = normalizeNetworkConfig(config);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "CONFIG_REQUIRED");
  }
});

test("空の設定は成功し、警告を付ける", () => {
  const r = normalizeNetworkConfig({});
  assert.equal(r.ok, true);
  assert.deepEqual(r.normalized, { type: "open-scraping.network-environment-config/v1" });
  assert.equal(r.warnings[0].code, "NO_NETWORK_SETTINGS");
});

test("入力オブジェクトは変更しない", () => {
  const input = { proxy: { url: "https://u:p@p.test", secret_ref: "s", no_proxy: [] } };
  const snapshot = JSON.stringify(input);
  normalizeNetworkConfig(input);
  assert.equal(JSON.stringify(input), snapshot);
});
