import assert from "node:assert/strict";
import test from "node:test";

import { normalizeNetworkConfig, normalizeNetworkConfigOutputs } from "../network-environment-config.mjs";

// 目的: オブジェクトでない入力（null・undefined・文字列・数値・配列）は CONFIG_REQUIRED で返し、例外を投げないこと
test("オブジェクトでない config は CONFIG_REQUIRED になる", () => {
  for (const config of [null, undefined, "proxy", 5, [], true]) {
    const result = normalizeNetworkConfig(config);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "CONFIG_REQUIRED");
  }
});

// 目的: TLS 検証を無効化する指定（値の型や深さが違っても）は、どこに置かれていても TLS_VERIFICATION_DISABLED になること
test("TLS 検証の無効化指定は入れ子でも拒否される", () => {
  const cases = [
    { proxy: { url: "https://proxy.example", reject_unauthorized: false } },
    { custom_ca: { certificates: [], strictSSL: "false" } },
    { mtls: { cert_ref: "a", key_ref: "b", insecure: 1 } },
    { proxy: { url: "https://proxy.example", insecure_skip_verify: true } },
    { proxy: { url: "https://proxy.example", verify: 0 } },
  ];
  for (const config of cases) {
    const result = normalizeNetworkConfig(config);
    assert.equal(result.ok, false, JSON.stringify(config));
    assert.equal(result.reason, "TLS_VERIFICATION_DISABLED", JSON.stringify(config));
  }
});

// 目的: 循環参照を持つ config でも無限再帰せず、安全側（失敗）の結果を返すこと
test("循環参照の config は例外を投げず失敗を返す", () => {
  const config = { proxy: { url: "https://proxy.example" } };
  config.proxy.self = config;
  const result = normalizeNetworkConfig(config);
  assert.equal(result.ok, false);
  assert.equal(typeof result.reason, "string");
});

// 目的: 資格情報の直接値（password・api-key など）は、値が空でもキー名だけで CREDENTIAL_VALUE_NOT_ALLOWED になること
test("資格情報の直接値のキーは拒否され、値を message に含めない", () => {
  const result = normalizeNetworkConfig({
    proxy: { url: "https://proxy.example", "api-key": "sekrit-value-123", secret_ref: "ok-ref" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "CREDENTIAL_VALUE_NOT_ALLOWED");
  assert.equal(result.message.includes("sekrit-value-123"), false);
});

// 目的: 未知のトップレベルキーや、JSON 由来の __proto__ キーは UNKNOWN_FIELD で拒否されること
test("未知のトップレベルキーと __proto__ キーは UNKNOWN_FIELD になる", () => {
  assert.equal(normalizeNetworkConfig({ foo: 1 }).reason, "UNKNOWN_FIELD");
  const fromJson = JSON.parse('{"__proto__":{"x":1}}');
  assert.equal(normalizeNetworkConfig(fromJson).reason, "UNKNOWN_FIELD");
  assert.equal({}.x, undefined);
});

// 目的: 40 段の入れ子の値は深さの上限を超えるため、安全側で失敗すること（例外にならない）
test("深すぎる入れ子の値は安全側で失敗する", () => {
  let deep = { leaf: 1 };
  for (let i = 0; i < 40; i += 1) deep = { child: deep };
  const result = normalizeNetworkConfig({ proxy: deep });
  assert.equal(result.ok, false);
});

// 目的: proxy の URL が http/https 以外・空・解析できない・ホスト名が無い時は PROXY_URL_INVALID になること
test("proxy.url の不正な形式は PROXY_URL_INVALID になる", () => {
  for (const url of ["ftp://x.example", "", "   ", "http://", "not a url", 42]) {
    const result = normalizeNetworkConfig({ proxy: { url } });
    assert.equal(result.ok, false, String(url));
    assert.equal(result.reason, "PROXY_URL_INVALID", String(url));
  }
});

// 目的: 10 万文字のホスト名でも例外なく、ok が真偽値の結果を返すこと
test("10万文字のホスト名でも例外なく結果を返す", () => {
  const url = `https://${"a".repeat(100_000)}.example`;
  const result = normalizeNetworkConfig({ proxy: { url } });
  assert.equal(typeof result.ok, "boolean");
});

// 目的: URL に認証情報があり secret_ref が無い時は PROXY_SECRET_REF_REQUIRED、あれば値を除いた URL にすること
test("URL の認証情報は secret_ref が必要で、結果から値が消える", () => {
  const missing = normalizeNetworkConfig({ proxy: { url: "http://user:s3cret@proxy.example:8080" } });
  assert.equal(missing.reason, "PROXY_SECRET_REF_REQUIRED");
  const ok = normalizeNetworkConfig({
    proxy: { url: "http://user:s3cret@proxy.example:8080", secret_ref: "proxy-ref" },
  });
  assert.equal(ok.ok, true);
  assert.equal(JSON.stringify(ok).includes("s3cret"), false);
  assert.equal(ok.normalized.proxy.url.includes("user:"), false);
});

// 目的: no_proxy が配列でない・要素が文字列でない・空文字の時は NO_PROXY_INVALID になること
test("no_proxy の不正な形は NO_PROXY_INVALID になる", () => {
  for (const no_proxy of ["localhost", [null], [5], ["  "], {}]) {
    const result = normalizeNetworkConfig({ proxy: { url: "https://proxy.example", no_proxy } });
    assert.equal(result.ok, false, JSON.stringify(no_proxy));
    assert.equal(result.reason, "NO_PROXY_INVALID", JSON.stringify(no_proxy));
  }
});

// 目的: 参照名は 128 文字までが有効で、129 文字・空白入り・数値は REF_NAME_INVALID、PEM の値は CREDENTIAL_VALUE_NOT_ALLOWED になること
test("参照名の境界と PEM 値の混入を検出する", () => {
  const ok128 = normalizeNetworkConfig({ proxy: { url: "https://proxy.example", secret_ref: "a".repeat(128) } });
  assert.equal(ok128.ok, true);
  const long129 = normalizeNetworkConfig({ proxy: { url: "https://proxy.example", secret_ref: "a".repeat(129) } });
  assert.equal(long129.reason, "REF_NAME_INVALID");
  assert.equal(normalizeNetworkConfig({ proxy: { url: "https://proxy.example", secret_ref: "a b" } }).reason, "REF_NAME_INVALID");
  assert.equal(normalizeNetworkConfig({ proxy: { url: "https://proxy.example", secret_ref: 5 } }).reason, "REF_NAME_INVALID");
  const pemRef = "-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----";
  const pem = normalizeNetworkConfig({ proxy: { url: "https://proxy.example", secret_ref: pemRef } });
  assert.equal(pem.reason, "CREDENTIAL_VALUE_NOT_ALLOWED");
  assert.equal(pem.message.includes("MIIB"), false);
});

// 目的: custom_ca の証明書が空・文字列でない・PEM でない・本文が不正なら、CUSTOM_CA_* で拒否されること
test("custom_ca の不正な証明書は拒否される", () => {
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: [] } }).reason, "CUSTOM_CA_INVALID");
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: [123] } }).reason, "CUSTOM_CA_NOT_PEM");
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: ["not pem"] } }).reason, "CUSTOM_CA_NOT_PEM");
  const badBody = "-----BEGIN CERTIFICATE-----\n!!!不正!!!\n-----END CERTIFICATE-----";
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: [badBody] } }).reason, "CUSTOM_CA_NOT_PEM");
  assert.equal(normalizeNetworkConfig({ custom_ca: { certificates: [], extra: 1 } }).reason, "UNKNOWN_FIELD");
});

// 目的: mtls は cert_ref と key_ref の両方が必要で、余分なキーは UNKNOWN_FIELD になること
test("mtls の欠けや余分なキーを検出する", () => {
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c" } }).reason, "MTLS_INVALID");
  assert.equal(normalizeNetworkConfig({ mtls: null }).reason, "MTLS_INVALID");
  assert.equal(normalizeNetworkConfig({ mtls: { cert_ref: "c", key_ref: "k", extra: 1 } }).reason, "UNKNOWN_FIELD");
});

// 目的: 空の config は ok になり NO_NETWORK_SETTINGS の警告を付け、Outputs 版は ok を含まない形で返すこと
test("空の config は警告付きの成功になり Outputs 版は ok を含まない", () => {
  const result = normalizeNetworkConfig({});
  assert.equal(result.ok, true);
  assert.equal(result.warnings[0].code, "NO_NETWORK_SETTINGS");
  const outputs = normalizeNetworkConfigOutputs({});
  assert.equal(Object.hasOwn(outputs, "ok"), false);
  assert.ok(Array.isArray(outputs.warnings));
});

// 目的: 入力オブジェクトは変更されないこと（正常な入力でも、失敗の入力でも）
test("入力の config は変更されない", () => {
  const config = { proxy: { url: "http://user:pw@proxy.example", secret_ref: "r", no_proxy: [" a "] } };
  const snapshot = JSON.stringify(config);
  normalizeNetworkConfig(config);
  normalizeNetworkConfigOutputs(config);
  assert.equal(JSON.stringify(config), snapshot);
});
