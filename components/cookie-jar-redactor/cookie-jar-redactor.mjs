/*
{
  "責務": "ユーザー提供の Netscape 形式 cookie jar を、値を含まない要約（name・domain・path・expires・secure・httpOnly）と警告に変換する（純粋関数）",
  "処理": [
    "inputs がオブジェクトで jar が文字列かを確かめ、UTF-8 で 256KiB を超えたら jar_too_large にする",
    "now を検査し、省略時は現在時刻の UNIX 秒を使う",
    "改行で分け、#HttpOnly_ の接頭辞を httpOnly として外し、空行と # で始まる注釈行は読み飛ばす",
    "タブ区切りの 7 項目以上を検査し、不正な行は invalid_line の警告にして捨てる",
    "期限切れ、secure と __Secure- / __Host- 接頭辞の不整合、__Host- の path・domain 条件違反を警告にする",
    "value 項目は読まず、出力は要約の 6 項目だけで組み立てる"
  ],
  "引数": {
    "inputs": "{ jar: Netscape 形式の cookie jar 文字列, now: 現在時刻の UNIX 秒の整数（省略可）}"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { cookies: [{ name, domain, path, expires, secure, httpOnly }], warnings: [{ line, code }] } }。失敗 { ok: false, reason }。expires は UNIX 秒、セッション Cookie（0）は null"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "missing_jar": "jar が文字列でない",
    "jar_too_large": "jar の UTF-8 バイト数が 256KiB を超える",
    "invalid_now": "now が 0 以上の整数でない"
  },
  "補足": [
    "value は出力にも警告の文言にも含めない（警告は line 番号と code だけを持つ）",
    "now を省略した時だけ現在時刻を読む。それ以外に外部の状態は読まない",
    "ネットワーク・ファイル書込みは行わない"
  ]
}
*/

// 入力 jar の上限（UTF-8 バイト数。256KiB）
const MAX_JAR_BYTES = 256 * 1024;
// curl などが httpOnly の Cookie を示す接頭辞（行頭の注釈と区別する）
const HTTPONLY_PREFIX = "#HttpOnly_";
// 1 行の項目数の下限（domain・flag・path・secure・expires・name・value）
const MIN_FIELD_COUNT = 7;

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "parseFlag": "Netscape 形式の TRUE / FALSE を真偽値にする" },
  "処理": [ "文字列が TRUE なら true、FALSE なら false、それ以外は undefined を返す" ],
  "引数": { "text": "フラグの項目" },
  "戻り値": { "result": "true / false、または不正なら undefined" }
}
*/
function parseFlag(text) {
  if (text === "TRUE") return true;
  if (text === "FALSE") return false;
  return undefined;
}

/*
{
  "責務": { "parseExpires": "期限の項目を UNIX 秒の整数にする" },
  "処理": [ "10 進の数字だけからなるかを確かめ、安全な整数なら数値にする" ],
  "引数": { "text": "期限の項目" },
  "戻り値": { "result": "0 以上の整数、または不正なら undefined" }
}
*/
function parseExpires(text) {
  if (!/^\d+$/.test(text)) return undefined;
  const value = Number(text);
  if (!Number.isSafeInteger(value)) return undefined;
  return value;
}

/*
{
  "責務": { "parseCookieLine": "接頭辞を除いた 1 行を項目ごとに検査し、要約に使う値を取り出す" },
  "処理": [
    "タブで分け、項目が 7 未満なら不正とする",
    "domain・name は空でないこと、path は / で始まること、flag は TRUE / FALSE、期限は整数であることを確かめる",
    "value 項目は取り出さない"
  ],
  "引数": {
    "body": "接頭辞を除いた 1 行の文字列",
    "httpOnly": "行頭に #HttpOnly_ があったかどうか"
  },
  "戻り値": { "result": "{ name, domain, path, expires（0 は null）, secure, httpOnly, includeSubdomains } または不正なら null" }
}
*/
function parseCookieLine(body, httpOnly) {
  const fields = body.split("\t");
  if (fields.length < MIN_FIELD_COUNT) return null;
  const [domain, includeSubdomainsText, path, secureText, expiresText, name] = fields;
  const includeSubdomains = parseFlag(includeSubdomainsText);
  const secure = parseFlag(secureText);
  const expires = parseExpires(expiresText);
  if (!domain || !name || !path.startsWith("/")) return null;
  if (includeSubdomains === undefined || secure === undefined || expires === undefined) return null;
  return {
    name,
    domain,
    path,
    expires: expires === 0 ? null : expires,
    secure,
    httpOnly,
    includeSubdomains
  };
}

/*
{
  "責務": { "collectWarnings": "1 件の Cookie について、期限切れと属性の不整合の警告を集める" },
  "処理": [
    "期限が now 以下なら expired を付ける",
    "__Secure- か __Host- の接頭辞があるのに secure でなければ secure_mismatch を 1 回付ける",
    "__Host- なのに path が / でない、または domain 全体に及ぶ（includeSubdomains）なら host_prefix_mismatch を付ける"
  ],
  "引数": {
    "cookie": "parseCookieLine の結果",
    "line": "元の行番号（1 始まり）",
    "now": "現在時刻の UNIX 秒"
  },
  "戻り値": { "result": "{ line, code } の配列" }
}
*/
function collectWarnings(cookie, line, now) {
  const warnings = [];
  if (cookie.expires !== null && cookie.expires <= now) {
    warnings.push({ line, code: "expired" });
  }
  const isSecurePrefix = cookie.name.startsWith("__Secure-");
  const isHostPrefix = cookie.name.startsWith("__Host-");
  if ((isSecurePrefix || isHostPrefix) && !cookie.secure) {
    warnings.push({ line, code: "secure_mismatch" });
  }
  if (isHostPrefix && (cookie.path !== "/" || cookie.includeSubdomains)) {
    warnings.push({ line, code: "host_prefix_mismatch" });
  }
  return warnings;
}

/*
{
  "責務": { "toSummary": "検査済みの Cookie から、値を含まない要約の 6 項目だけを作る" },
  "処理": [ "name・domain・path・expires・secure・httpOnly を新しいオブジェクトに詰める" ],
  "引数": { "cookie": "parseCookieLine の結果" },
  "戻り値": { "result": "{ name, domain, path, expires, secure, httpOnly }" },
  "補足": [ "includeSubdomains は出力しない（要約の 6 項目に限る）" ]
}
*/
function toSummary(cookie) {
  return {
    name: cookie.name,
    domain: cookie.domain,
    path: cookie.path,
    expires: cookie.expires,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly
  };
}

/*
{
  "責務": "Netscape 形式の cookie jar を値を含まない要約と警告に変換する（純粋関数）",
  "処理": [
    "inputs がオブジェクトで jar が文字列かを確かめ、256KiB 超は失敗にする",
    "now を検査し、省略時は現在時刻を使う",
    "行ごとに #HttpOnly_ を外し、空行と注釈行を飛ばし、項目を検査する",
    "不正な行は invalid_line の警告にして捨て、正しい行は要約にし属性の警告を付ける"
  ],
  "引数": {
    "inputs": "{ jar: Netscape 形式の文字列, now: 現在時刻の UNIX 秒（省略可）}"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { cookies, warnings } }。失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "missing_jar": "jar が文字列でない",
    "jar_too_large": "jar が 256KiB を超える",
    "invalid_now": "now が 0 以上の整数でない"
  },
  "補足": [ "value は出力しない", "警告の本文に行の内容を入れない" ]
}
*/
export function summarizeJar(inputs) {
  // 入力がオブジェクトでなければ検査できない
  if (inputs === null || typeof inputs !== "object") {
    return fail("invalid_input");
  }
  const jar = inputs.jar;
  if (typeof jar !== "string") {
    return fail("missing_jar");
  }
  // 上限は UTF-8 のバイト数で判定する
  if (Buffer.byteLength(jar, "utf8") > MAX_JAR_BYTES) {
    return fail("jar_too_large");
  }

  // 期限切れの判定に使う現在時刻。省略時だけ時計を読む
  let now;
  if (inputs.now === undefined) {
    now = Math.floor(Date.now() / 1000);
  } else if (Number.isSafeInteger(inputs.now) && inputs.now >= 0) {
    now = inputs.now;
  } else {
    return fail("invalid_now");
  }

  const cookies = [];
  const warnings = [];
  const lines = jar.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    // 行番号は 1 始まり
    const lineNumber = index + 1;
    const raw = lines[index];
    let httpOnly = false;
    let body = raw;
    if (raw.startsWith(HTTPONLY_PREFIX)) {
      httpOnly = true;
      body = raw.slice(HTTPONLY_PREFIX.length);
    } else if (raw.trim() === "" || raw.startsWith("#")) {
      // 空行と注釈行は読み飛ばす
      continue;
    }

    const cookie = parseCookieLine(body, httpOnly);
    if (cookie === null) {
      warnings.push({ line: lineNumber, code: "invalid_line" });
      continue;
    }
    cookies.push(toSummary(cookie));
    warnings.push(...collectWarnings(cookie, lineNumber, now));
  }
  return { ok: true, value: { cookies, warnings } };
}
