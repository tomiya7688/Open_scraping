import assert from "node:assert/strict";
import test from "node:test";

import { summarizeJar } from "../cookie-jar-redactor.mjs";

// 目的: inputs がオブジェクトでない場合は invalid_input、jar が文字列でない場合は missing_jar とすること
test("inputs と jar の型の不正を例外なく拒否する", () => {
  for (const inputs of [null, undefined, 42, "jar"]) {
    assert.deepEqual(summarizeJar(inputs), { ok: false, reason: "invalid_input" });
  }
  for (const inputs of [{}, { jar: null }, { jar: 42 }]) {
    assert.deepEqual(summarizeJar(inputs), { ok: false, reason: "missing_jar" });
  }
});

// 目的: jar の UTF-8 バイト数の境界（256KiB ちょうどは通り、1バイト超は jar_too_large）を確かめること
test("jar のバイト上限の境界", () => {
  const exact = "#" + "a".repeat(262_143);
  assert.equal(summarizeJar({ jar: exact, now: 0 }).ok, true);
  assert.deepEqual(summarizeJar({ jar: exact + "a", now: 0 }), { ok: false, reason: "jar_too_large" });
});

// 目的: now の不正値（負数・小数・NaN・文字列・Infinity）を invalid_now とし、0 と空の jar は通すこと
test("now の不正値は invalid_now、0 と空 jar は通る", () => {
  for (const now of [-1, 1.5, NaN, "100", Infinity]) {
    assert.deepEqual(summarizeJar({ jar: "", now }), { ok: false, reason: "invalid_now" }, String(now));
  }
  assert.deepEqual(summarizeJar({ jar: "", now: 0 }), { ok: true, value: { cookies: [], warnings: [] } });
});

// 目的: value の値を結果にも警告にも含めないこと（要約だけを返すこと）
test("Cookie の value は出力に含まれない", () => {
  const jar = "example.com\tTRUE\t/\tTRUE\t0\tsid\tSECRET_VALUE_123";
  const result = summarizeJar({ jar, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.value.cookies.length, 1);
  assert.equal(JSON.stringify(result).includes("SECRET_VALUE_123"), false);
});

// 目的: 不正な行（項目不足・空の name・path が / でない・flag 不正・期限が小数や安全整数外・#HttpOnly_ だけ・空の domain）を invalid_line として捨てること
test("不正な行は invalid_line の警告になり捨てられる", () => {
  const lines = [
    "a\tTRUE\t/\tFALSE\t0\tn",
    "d\tTRUE\t/\tFALSE\t0\t\tv",
    "d\tTRUE\tnoslash\tFALSE\t0\tn\tv",
    "d\tMAYBE\t/\tFALSE\t0\tn\tv",
    "d\tTRUE\t/\tFALSE\t1e3\tn\tv",
    "d\tTRUE\t/\tFALSE\t99999999999999999999\tn\tv",
    "#HttpOnly_",
    "\tTRUE\t/\tFALSE\t0\tn\tv",
  ];
  const result = summarizeJar({ jar: lines.join("\r\n"), now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.value.cookies.length, 0);
  assert.deepEqual(result.value.warnings, lines.map((_, i) => ({ line: i + 1, code: "invalid_line" })));
});

// 目的: 期限切れ、__Secure- と __Host- の不整合の警告が正しく付き、#HttpOnly_ の接頭辞が httpOnly になること
test("期限切れと接頭辞の不整合の警告", () => {
  const jar = [
    "d\tFALSE\t/\tFALSE\t100\t__Host-a\tv",
    "d\tTRUE\t/x\tTRUE\t0\t__Host-b\tv",
    "#HttpOnly_d\tFALSE\t/\tTRUE\t0\tn\tv",
  ].join("\n");
  const result = summarizeJar({ jar, now: 1000 });
  assert.deepEqual(result.value.warnings, [
    { line: 1, code: "expired" },
    { line: 1, code: "secure_mismatch" },
    { line: 2, code: "host_prefix_mismatch" },
  ]);
  assert.equal(result.value.cookies[2].httpOnly, true);
});

// 目的: 1000行の正しい jar でも例外なく全件を要約し、警告が無いこと
test("1000行の正しい jar を例外なく要約する", () => {
  const jar = Array.from({ length: 1000 }, (_, i) => `d${i}.example\tFALSE\t/\tFALSE\t0\tn${i}\tv`).join("\r\n");
  const result = summarizeJar({ jar, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.value.cookies.length, 1000);
  assert.equal(result.value.warnings.length, 0);
});
