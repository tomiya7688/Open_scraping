import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { summarizeJar } from "../cookie-jar-redactor.mjs";

// 固定の現在時刻（UNIX 秒）。期限切れの判定を再現可能にする
const NOW = 1800000000;
// テストで使う値の目印。出力に一度も現れてはならない
const SECRET = "SECRET-VALUE-7f3a";

/*
{
  "責務": { "cookieLine": "Netscape 形式の 1 行を作る（値は SECRET を既定にする）" },
  "処理": [ "domain・flag・path・secure・expires・name・value を TAB で連結する" ],
  "引数": {
    "fields": "{ domain, includeSubdomains, path, secure, expires, name, value } の上書き項目"
  },
  "戻り値": { "result": "1 行の文字列（改行なし）" }
}
*/
function cookieLine(fields = {}) {
  const f = {
    domain: ".example.com",
    includeSubdomains: "TRUE",
    path: "/",
    secure: "TRUE",
    expires: "1900000000",
    name: "sid",
    value: SECRET,
    ...fields
  };
  return [f.domain, f.includeSubdomains, f.path, f.secure, f.expires, f.name, f.value].join("\t");
}

/*
{
  "責務": { "jarOf": "行の配列を改行で連結して jar 文字列にする" },
  "処理": [ "改行（LF）で連結する" ],
  "引数": { "lines": "文字列の配列" },
  "戻り値": { "result": "jar 文字列" }
}
*/
function jarOf(lines) {
  return lines.join("\n");
}

/*
{
  "責務": { "run": "summarizeJar を now 固定で呼ぶ" },
  "処理": [ "inputs に now を足して summarizeJar を呼ぶ" ],
  "引数": { "jar": "jar 文字列", "extra": "inputs に足す項目（省略可）" },
  "戻り値": { "result": "summarizeJar の結果" }
}
*/
function run(jar, extra = {}) {
  return summarizeJar({ jar, now: NOW, ...extra });
}

test("6 項目の要約を返し、expires は 0 なら null、期限は UNIX 秒になる", () => {
  const jar = jarOf([
    cookieLine({ name: "a", expires: "1900000000" }),
    cookieLine({ name: "b", expires: "0", secure: "FALSE", includeSubdomains: "FALSE", domain: "example.org" })
  ]);
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.cookies, [
    { name: "a", domain: ".example.com", path: "/", expires: 1900000000, secure: true, httpOnly: false },
    { name: "b", domain: "example.org", path: "/", expires: null, secure: false, httpOnly: false }
  ]);
  assert.deepEqual(r.value.warnings, []);
});

test("#HttpOnly_ の行は httpOnly が true になり、接頭辞を外して読む", () => {
  const jar = "#HttpOnly_" + cookieLine({ name: "h", includeSubdomains: "FALSE", domain: "a.example.com" });
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.equal(r.value.cookies.length, 1);
  assert.equal(r.value.cookies[0].name, "h");
  assert.equal(r.value.cookies[0].domain, "a.example.com");
  assert.equal(r.value.cookies[0].httpOnly, true);
});

test("出力に value は一切含まれない（JSON 文字列に目印が現れない）", () => {
  const jar = jarOf([
    cookieLine({ name: "plain" }),
    "#HttpOnly_" + cookieLine({ name: "__Host-x", path: "/", includeSubdomains: "FALSE", domain: "a.example.com", secure: "FALSE" }),
    cookieLine({ name: "broken", expires: "abc" }),
    cookieLine({ name: "old", expires: "1" })
  ]);
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.equal(r.value.cookies.length, 3);
  assert.equal(JSON.stringify(r).includes(SECRET), false);
  for (const cookie of r.value.cookies) {
    assert.deepEqual(Object.keys(cookie), ["name", "domain", "path", "expires", "secure", "httpOnly"]);
  }
});

test("警告の文言にも行の内容（value）を含めない", () => {
  const jar = cookieLine({ name: "x", expires: "bad", value: SECRET });
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.warnings, [{ line: 1, code: "invalid_line" }]);
  assert.equal(JSON.stringify(r).includes(SECRET), false);
});

test("期限切れ（expires が now 以下）は expired の警告になり、Cookie は要約に残る", () => {
  const jar = jarOf([
    cookieLine({ name: "old", expires: String(NOW - 1) }),
    cookieLine({ name: "edge", expires: String(NOW) }),
    cookieLine({ name: "fresh", expires: String(NOW + 1) })
  ]);
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.cookies.map((c) => c.name), ["old", "edge", "fresh"]);
  assert.deepEqual(r.value.warnings, [
    { line: 1, code: "expired" },
    { line: 2, code: "expired" }
  ]);
});

test("now を省略すると現在時刻で期限切れを判定する", () => {
  const r = summarizeJar({ jar: cookieLine({ name: "ancient", expires: "1" }) });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.warnings, [{ line: 1, code: "expired" }]);
});

test("__Secure- の接頭辞で secure が FALSE なら secure_mismatch", () => {
  const r = run(cookieLine({ name: "__Secure-id", secure: "FALSE", includeSubdomains: "FALSE", domain: "a.example.com" }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.warnings, [{ line: 1, code: "secure_mismatch" }]);
});

test("__Host- は secure 必須・path が / 必須・includeSubdomains 不可", () => {
  const ok = run(cookieLine({ name: "__Host-ok", secure: "TRUE", path: "/", includeSubdomains: "FALSE", domain: "a.example.com" }));
  assert.deepEqual(ok.value.warnings, []);

  const insecure = run(cookieLine({ name: "__Host-a", secure: "FALSE", path: "/", includeSubdomains: "FALSE", domain: "a.example.com" }));
  assert.deepEqual(insecure.value.warnings, [{ line: 1, code: "secure_mismatch" }]);

  const badPath = run(cookieLine({ name: "__Host-b", secure: "TRUE", path: "/app", includeSubdomains: "FALSE", domain: "a.example.com" }));
  assert.deepEqual(badPath.value.warnings, [{ line: 1, code: "host_prefix_mismatch" }]);

  const wide = run(cookieLine({ name: "__Host-c", secure: "FALSE", path: "/app", includeSubdomains: "TRUE" }));
  assert.deepEqual(wide.value.warnings, [
    { line: 1, code: "secure_mismatch" },
    { line: 1, code: "host_prefix_mismatch" }
  ]);
});

test("接頭辞の無い Cookie は secure が FALSE でも警告にならない", () => {
  const r = run(cookieLine({ name: "plain", secure: "FALSE", includeSubdomains: "FALSE", domain: "a.example.com" }));
  assert.deepEqual(r.value.warnings, []);
});

test("不正な行は invalid_line の警告になり、要約から外れる", () => {
  const jar = jarOf([
    "only\tthree\tfields",
    cookieLine({ name: "good", includeSubdomains: "FALSE", domain: "a.example.com", secure: "FALSE" }),
    cookieLine({ name: "", secure: "TRUE" }),
    cookieLine({ name: "p", path: "relative" }),
    cookieLine({ name: "f", secure: "yes" }),
    cookieLine({ name: "e", expires: "-5" }),
    cookieLine({ name: "d", domain: "" }),
    cookieLine({ name: "i", includeSubdomains: "maybe" })
  ]);
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.cookies.map((c) => c.name), ["good"]);
  assert.deepEqual(r.value.warnings.map((w) => w.line), [1, 3, 4, 5, 6, 7, 8]);
  assert.ok(r.value.warnings.every((w) => w.code === "invalid_line"));
});

test("注釈行と空行は読み飛ばす。CRLF の改行も扱う", () => {
  const jar = ["# Netscape HTTP Cookie File", "", "   ", cookieLine({ name: "c1", includeSubdomains: "FALSE", domain: "a.example.com", secure: "FALSE" })].join("\r\n");
  const r = run(jar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.cookies.map((c) => c.name), ["c1"]);
  assert.deepEqual(r.value.warnings, []);
});

test("空の jar は cookies と warnings が空の成功になる", () => {
  assert.deepEqual(run("").value, { cookies: [], warnings: [] });
});

test("jar が 256KiB（UTF-8 バイト数）ちょうどなら受け付け、1 バイトでも超えたら jar_too_large", () => {
  // 「あ」は UTF-8 で 3 バイト。87381 文字で 262143 バイト、「a」を足して 262144 バイト
  const exact = "あ".repeat(87381) + "a";
  assert.equal(Buffer.byteLength(exact, "utf8"), 256 * 1024);
  assert.equal(run(exact).ok, true);

  const over = exact + "a";
  assert.deepEqual(run(over), { ok: false, reason: "jar_too_large" });
});

test("jar が文字列でなければ missing_jar、inputs がオブジェクトでなければ invalid_input", () => {
  assert.deepEqual(summarizeJar({ now: NOW }), { ok: false, reason: "missing_jar" });
  assert.deepEqual(summarizeJar({ jar: 12 }), { ok: false, reason: "missing_jar" });
  assert.deepEqual(summarizeJar(null), { ok: false, reason: "invalid_input" });
  assert.deepEqual(summarizeJar("jar"), { ok: false, reason: "invalid_input" });
});

test("now が 0 以上の整数でなければ invalid_now", () => {
  for (const now of [-1, 1.5, "100", NaN, Infinity]) {
    assert.deepEqual(summarizeJar({ jar: "", now }), { ok: false, reason: "invalid_now" });
  }
});

test("純粋関数: 同じ入力は同じ結果になり、入力を書き換えない", () => {
  const inputs = { jar: cookieLine({ name: "p" }), now: NOW };
  const before = JSON.stringify(inputs);
  assert.deepEqual(summarizeJar(inputs), summarizeJar(inputs));
  assert.equal(JSON.stringify(inputs), before);
});

test("モジュールはネットワーク・ファイル・子プロセスを import しない", () => {
  const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "cookie-jar-redactor.mjs"), "utf8");
  assert.equal(/from\s+["'](node:)?(fs|net|http|https|dns|tls|child_process|dgram)["']|\bfetch\s*\(/.test(source), false);
});
