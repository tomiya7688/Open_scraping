/*
{
  "責務": "利用者のネットワーク環境設定（proxy、custom CA、mTLS）を検証し、秘密を含まない正規形に変換する",
  "処理": "TLS 検証無効化の指定を最優先で拒否する。未知のフィールドと資格情報の直接値を拒否する。proxy の URL は http/https のみ許可し、認証情報は secret_ref に分離して URL からは除く。custom_ca は PEM 証明書のみ許可する。mtls は参照名のみ許可する。成功時は正規化した設定と警告を返す",
  "引数": "config: { proxy?: { url, no_proxy?, secret_ref? }, custom_ca?: { certificates }, mtls?: { cert_ref, key_ref } }",
  "戻り値": "成功時 { ok: true, normalized, warnings }。失敗時 { ok: false, reason, message }。reason は TLS_VERIFICATION_DISABLED などの固定コード",
  "補足": "実体の資格情報・秘密鍵の値は一切受け取らず、出力・警告・エラーにも含めない。例外は投げず、失敗は値で返す"
}
*/

// 正規化済み設定の型名
export const NETWORK_CONFIG_TYPE = "open-scraping.network-environment-config/v1";
// 警告一覧の型名
export const NETWORK_WARNINGS_TYPE = "open-scraping.network-environment-warnings/v1";

// TLS 検証を無効化する指定のキー（正規化後の比較名）。値が false なら無効化とみなす
const TLS_DISABLE_WHEN_FALSE = new Set([
  "rejectunauthorized", "rejectunauthorised", "strictssl", "verify", "verifyssl",
  "tlsverify", "checkserveridentity"
]);
// TLS 検証を無効化する指定のキー。値が真（false 以外）なら無効化とみなす
const TLS_DISABLE_WHEN_TRUE = new Set([
  "insecure", "allowinsecure", "insecureskipverify", "skipverify",
  "dangerouslyignoreerrors", "ignoreerrors"
]);
// 資格情報の直接値を表すキー（正規化後の比較名）。これらは参照名としても受け付けない
const CREDENTIAL_KEYS = new Set([
  "password", "passwd", "pass", "username", "user", "token", "apikey",
  "secret", "privatekey", "key", "cert", "certificate", "pem"
]);
// 参照名の形式。英数字・._- のみ、1〜128 文字
const REF_NAME_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
// PEM 証明書の形式（BEGIN/END で囲まれ、本文は Base64 文字のみ）
const PEM_CERTIFICATE_PATTERN =
  /^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/;
// 秘密鍵・資格情報の直接値を示す文字列の目印
const SECRET_MARKER_PATTERN = /-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)-----/;

/*
{
  "責務": "失敗結果を作る",
  "処理": "reason と message を持つ失敗オブジェクトを返す",
  "引数": { "reason": "固定の失敗コード", "message": "利用者向けの説明（秘密の値を含めない）" },
  "戻り値": { "result": "{ ok: false, reason, message }" }
}
*/
function fail(reason, message) {
  return { ok: false, reason, message };
}

/*
{
  "責務": "キー名を比較用に正規化する",
  "処理": "小文字化し、'_' '-' を取り除く",
  "引数": { "key": "オブジェクトのキー名" },
  "戻り値": { "name": "比較用の文字列" }
}
*/
function compareName(key) {
  return key.toLowerCase().replace(/[_-]/g, "");
}

/*
{
  "責務": "設定全体から TLS 検証を無効化する指定を探す",
  "処理": "オブジェクトと配列を再帰的に走査し、無効化を示すキーと値の組があれば true を返す",
  "引数": { "value": "走査する値", "depth": "現在の深さ（上限を超えたら無効化扱いで打ち切る）" },
  "戻り値": { "found": "無効化の指定があれば true" },
  "補足": "深さの上限は 32。超えた場合は安全側に倒して true を返す"
}
*/
function hasTlsDisableSetting(value, depth = 0) {
  if (depth > 32) return true;
  if (Array.isArray(value)) {
    return value.some((item) => hasTlsDisableSetting(item, depth + 1));
  }
  if (value === null || typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value)) {
    const name = compareName(key);
    if (TLS_DISABLE_WHEN_FALSE.has(name) && (child === false || child === "false" || child === 0)) {
      return true;
    }
    if (TLS_DISABLE_WHEN_TRUE.has(name) && child !== false && child !== undefined && child !== null) {
      return true;
    }
    if (hasTlsDisableSetting(child, depth + 1)) return true;
  }
  return false;
}

/*
{
  "責務": "設定全体に資格情報の直接値が含まれないかを確かめる",
  "処理": "オブジェクトを再帰的に走査し、資格情報を示すキーがあれば true を返す。secret_ref や cert_ref のような参照名のキーは対象外",
  "引数": { "value": "走査する値", "depth": "現在の深さ" },
  "戻り値": { "found": "資格情報の直接値を示すキーがあれば true" }
}
*/
function hasCredentialKey(value, depth = 0) {
  if (depth > 32) return true;
  if (Array.isArray(value)) {
    return value.some((item) => hasCredentialKey(item, depth + 1));
  }
  if (value === null || typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value)) {
    if (CREDENTIAL_KEYS.has(compareName(key))) return true;
    if (hasCredentialKey(child, depth + 1)) return true;
  }
  return false;
}

/*
{
  "責務": "参照名（secret_ref, cert_ref, key_ref）の形式を確かめる",
  "処理": "文字列であり、REF_NAME_PATTERN に一致し、PEM らしい値を含まないことを確かめる",
  "引数": { "value": "検査する値", "path": "エラー表示用のパス（例: mtls.cert_ref）" },
  "戻り値": { "result": "正しければ null、誤りがあれば失敗オブジェクト" }
}
*/
function checkRefName(value, path) {
  if (typeof value !== "string") {
    return fail("REF_NAME_INVALID", path + " は参照名の文字列である必要があります");
  }
  if (SECRET_MARKER_PATTERN.test(value)) {
    return fail("CREDENTIAL_VALUE_NOT_ALLOWED", path + " に証明書や秘密鍵の値は指定できません。参照名を指定してください");
  }
  if (!REF_NAME_PATTERN.test(value)) {
    return fail("REF_NAME_INVALID", path + " は英数字と . _ - のみの 1〜128 文字の参照名である必要があります");
  }
  return null;
}

/*
{
  "責務": "proxy の設定を検証し、認証情報を分離した正規形にする",
  "処理": [
    "url を URL として解析し、protocol が http: または https: で hostname が空でないことを確かめる",
    "userinfo（user:pass@）があれば URL から除き、secret_ref が無ければ失敗にする",
    "no_proxy は空でない文字列の配列であることを確かめ、前後の空白を除く",
    "secret_ref があれば参照名として検査する"
  ],
  "引数": { "proxy": "proxy の設定オブジェクト" },
  "戻り値": {
    "result": "成功時 { ok: true, value: { url, no_proxy, secret_ref? }, warnings }。失敗時は失敗オブジェクト"
  },
  "補足": "失敗の message に URL 全体を含めない（認証情報を漏らさないため）"
}
*/
function normalizeProxy(proxy) {
  if (proxy === null || typeof proxy !== "object" || Array.isArray(proxy)) {
    return fail("PROXY_INVALID", "proxy はオブジェクトである必要があります");
  }
  const allowedKeys = new Set(["url", "no_proxy", "secret_ref"]);
  for (const key of Object.keys(proxy)) {
    if (!allowedKeys.has(key)) {
      return fail("UNKNOWN_FIELD", "proxy に未知のフィールドがあります");
    }
  }
  if (typeof proxy.url !== "string" || proxy.url.trim() === "") {
    return fail("PROXY_URL_INVALID", "proxy.url は空でない文字列である必要があります");
  }

  let url;
  try {
    url = new URL(proxy.url.trim());
  } catch {
    return fail("PROXY_URL_INVALID", "proxy.url を URL として解析できません");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("PROXY_URL_INVALID", "proxy.url は http または https のみ許可します");
  }
  if (url.hostname === "") {
    return fail("PROXY_URL_INVALID", "proxy.url にホスト名がありません");
  }

  const warnings = [];
  let secretRef;
  const hasUserinfo = url.username !== "" || url.password !== "";
  if (hasUserinfo) {
    // 認証情報は URL から除き、参照名で分離する。値そのものは保持しない
    url.username = "";
    url.password = "";
    if (proxy.secret_ref === undefined) {
      return fail("PROXY_SECRET_REF_REQUIRED", "URL に認証情報を含む場合は secret_ref（参照名）を指定してください");
    }
    warnings.push({
      code: "PROXY_CREDENTIALS_MASKED",
      path: "proxy.url",
      message: "proxy.url の認証情報は除去し、secret_ref に分離しました"
    });
  }

  if (proxy.secret_ref !== undefined) {
    const refError = checkRefName(proxy.secret_ref, "proxy.secret_ref");
    if (refError) return refError;
    secretRef = proxy.secret_ref;
  }

  let noProxy = [];
  if (proxy.no_proxy !== undefined) {
    if (!Array.isArray(proxy.no_proxy)) {
      return fail("NO_PROXY_INVALID", "proxy.no_proxy は配列である必要があります");
    }
    for (const entry of proxy.no_proxy) {
      if (typeof entry !== "string" || entry.trim() === "") {
        return fail("NO_PROXY_INVALID", "proxy.no_proxy の各要素は空でない文字列である必要があります");
      }
    }
    noProxy = proxy.no_proxy.map((entry) => entry.trim());
  }

  const value = { url: url.toString(), no_proxy: noProxy };
  if (secretRef !== undefined) value.secret_ref = secretRef;
  return { ok: true, value, warnings };
}

/*
{
  "責務": "custom_ca の証明書が PEM 形式かを確かめ、正規形にする",
  "処理": [
    "certificates が空でない配列であることを確かめる",
    "各要素が -----BEGIN CERTIFICATE----- で始まり -----END CERTIFICATE----- で終わる PEM であることを確かめる",
    "前後の空白を除き、末尾に改行を 1 つ付ける"
  ],
  "引数": { "customCa": "custom_ca の設定オブジェクト" },
  "戻り値": { "result": "成功時 { ok: true, value: { certificates } }。失敗時は失敗オブジェクト" }
}
*/
function normalizeCustomCa(customCa) {
  if (customCa === null || typeof customCa !== "object" || Array.isArray(customCa)) {
    return fail("CUSTOM_CA_INVALID", "custom_ca はオブジェクトである必要があります");
  }
  for (const key of Object.keys(customCa)) {
    if (key !== "certificates") {
      return fail("UNKNOWN_FIELD", "custom_ca に未知のフィールドがあります");
    }
  }
  if (!Array.isArray(customCa.certificates) || customCa.certificates.length === 0) {
    return fail("CUSTOM_CA_INVALID", "custom_ca.certificates は 1 件以上の PEM 文字列の配列である必要があります");
  }

  const certificates = [];
  for (const cert of customCa.certificates) {
    if (typeof cert !== "string") {
      return fail("CUSTOM_CA_NOT_PEM", "custom_ca.certificates の要素は PEM 文字列である必要があります");
    }
    const trimmed = cert.trim();
    if (!trimmed.startsWith("-----BEGIN CERTIFICATE-----")) {
      return fail("CUSTOM_CA_NOT_PEM", "証明書は -----BEGIN CERTIFICATE----- で始まる PEM 形式のみ許可します");
    }
    if (!PEM_CERTIFICATE_PATTERN.test(trimmed)) {
      return fail("CUSTOM_CA_NOT_PEM", "証明書の PEM 形式が不正です");
    }
    certificates.push(trimmed + "\n");
  }
  return { ok: true, value: { certificates } };
}

/*
{
  "責務": "mtls の参照名を検査し、正規形にする",
  "処理": "cert_ref と key_ref が参照名の形式であることを確かめ、他のフィールドがあれば拒否する",
  "引数": { "mtls": "mtls の設定オブジェクト" },
  "戻り値": { "result": "成功時 { ok: true, value: { cert_ref, key_ref } }。失敗時は失敗オブジェクト" },
  "補足": "実体の証明書・鍵は受け取らない。ファイルパスも参照名として扱わず、形式違いは拒否する"
}
*/
function normalizeMtls(mtls) {
  if (mtls === null || typeof mtls !== "object" || Array.isArray(mtls)) {
    return fail("MTLS_INVALID", "mtls はオブジェクトである必要があります");
  }
  for (const key of Object.keys(mtls)) {
    if (key !== "cert_ref" && key !== "key_ref") {
      return fail("UNKNOWN_FIELD", "mtls に未知のフィールドがあります");
    }
  }
  if (mtls.cert_ref === undefined || mtls.key_ref === undefined) {
    return fail("MTLS_INVALID", "mtls には cert_ref と key_ref の両方が必要です");
  }
  const certError = checkRefName(mtls.cert_ref, "mtls.cert_ref");
  if (certError) return certError;
  const keyError = checkRefName(mtls.key_ref, "mtls.key_ref");
  if (keyError) return keyError;
  return { ok: true, value: { cert_ref: mtls.cert_ref, key_ref: mtls.key_ref } };
}

/*
{
  "責務": "利用者のネットワーク環境設定を検証し、秘密を含まない正規形と警告に変換する",
  "処理": [
    "config がオブジェクトであることを確かめる",
    "TLS 検証の無効化指定があれば TLS_VERIFICATION_DISABLED で失敗する",
    "資格情報の直接値を示すキーがあれば CREDENTIAL_VALUE_NOT_ALLOWED で失敗する",
    "未知のトップレベルフィールドを UNKNOWN_FIELD で拒否する",
    "proxy, custom_ca, mtls をそれぞれ検証し、正規形に入れる",
    "設定が空なら警告を付ける"
  ],
  "引数": { "config": "利用者の設定オブジェクト（proxy, custom_ca, mtls を任意に含む）" },
  "戻り値": {
    "result": "成功時 { ok: true, normalized: { type, proxy?, custom_ca?, mtls? }, warnings: [{ code, path, message }] }。失敗時 { ok: false, reason, message }"
  },
  "エラー": {
    "CONFIG_REQUIRED": "config がオブジェクトでない",
    "TLS_VERIFICATION_DISABLED": "TLS 検証を無効化する指定がある",
    "CREDENTIAL_VALUE_NOT_ALLOWED": "資格情報や秘密鍵の値が含まれる",
    "UNKNOWN_FIELD": "未知のフィールドがある",
    "PROXY_*, NO_PROXY_INVALID, CUSTOM_CA_*, MTLS_INVALID, REF_NAME_INVALID": "各項目の検証失敗"
  },
  "補足": "入力オブジェクトは変更しない。失敗時の message に秘密の値を含めない"
}
*/
export function normalizeNetworkConfig(config) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return fail("CONFIG_REQUIRED", "config はオブジェクトである必要があります");
  }
  if (hasTlsDisableSetting(config)) {
    return fail("TLS_VERIFICATION_DISABLED", "TLS 検証を無効化する指定は許可しません");
  }
  if (hasCredentialKey(config)) {
    return fail("CREDENTIAL_VALUE_NOT_ALLOWED", "資格情報の直接値は受け取れません。secret_ref または参照名を使ってください");
  }
  const allowedKeys = new Set(["proxy", "custom_ca", "mtls"]);
  for (const key of Object.keys(config)) {
    if (!allowedKeys.has(key)) {
      return fail("UNKNOWN_FIELD", "config に未知のフィールドがあります");
    }
  }

  const normalized = { type: NETWORK_CONFIG_TYPE };
  const warnings = [];

  if (config.proxy !== undefined) {
    const proxy = normalizeProxy(config.proxy);
    if (proxy.ok === false) return proxy;
    normalized.proxy = proxy.value;
    warnings.push(...proxy.warnings);
  }

  if (config.custom_ca !== undefined) {
    const customCa = normalizeCustomCa(config.custom_ca);
    if (customCa.ok === false) return customCa;
    normalized.custom_ca = customCa.value;
  }

  if (config.mtls !== undefined) {
    const mtls = normalizeMtls(config.mtls);
    if (mtls.ok === false) return mtls;
    normalized.mtls = mtls.value;
  }

  if (normalized.proxy === undefined && normalized.custom_ca === undefined && normalized.mtls === undefined) {
    warnings.push({
      code: "NO_NETWORK_SETTINGS",
      path: "config",
      message: "ネットワーク環境の設定がありません。既定の接続を使います"
    });
  }

  return { ok: true, normalized, warnings };
}

/*
{
  "責務": "normalizeNetworkConfig を operation の戻り値に合わせた形で返す",
  "処理": "normalizeNetworkConfig の結果を受け、成功なら normalized と warnings だけを返す。失敗はそのまま返す",
  "引数": { "config": "利用者の設定オブジェクト" },
  "戻り値": { "result": "成功時 { normalized, warnings }。失敗時 { ok: false, reason, message }" }
}
*/
export function normalizeNetworkConfigOutputs(config) {
  const result = normalizeNetworkConfig(config);
  if (result.ok === false) return result;
  return { normalized: result.normalized, warnings: result.warnings };
}
