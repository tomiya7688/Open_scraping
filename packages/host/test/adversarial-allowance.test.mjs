import assert from "node:assert/strict";
import test from "node:test";

import { findAllowance, registerAllowance } from "../dist/index.js";

const NOW = 1_000_000;
const DAY = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 1000;

/*
{
  "責務": "正常な許可1件の基準値を返す",
  "処理": "期限は現在+1時間、ポート443、スキームhttpsの有効な許可を新規生成する",
  "引数": "なし",
  "戻り値": "DestinationAllowance 相当のオブジェクト"
}
*/
function baseEntry() {
  return { hostname: "example.com", expiresAtMs: NOW + 3600_000, ports: [443], schemes: ["https"] };
}

/*
{
  "責務": "基準値に上書きを適用した許可を作る（null/undefined はそのまま返す）",
  "処理": "baseEntry() の結果に overrides を展開する",
  "引数": "overrides: 上書きする項目（null/undefined の場合は入力をそのまま返す）",
  "戻り値": "上書き後の入力値"
}
*/
function makeEntry(overrides) {
  if (overrides === null || overrides === undefined) return overrides;
  return { ...baseEntry(), ...overrides };
}

/*
{
  "責務": "registerAllowance の戻り値が規定の形かを検証する",
  "処理": "オブジェクトであり ok が真偽値であること、ok:true なら allowances 配列、ok:false なら reason 文字列があることを確認する",
  "引数": "r: registerAllowance の戻り値",
  "戻り値": "なし（形が不正なら assert が失敗する）"
}
*/
function assertRegisterShape(r) {
  assert.equal(typeof r, "object");
  assert.notEqual(r, null);
  assert.equal(typeof r.ok, "boolean");
  if (r.ok) assert.ok(Array.isArray(r.allowances));
  else assert.equal(typeof r.reason, "string");
}

/*
{
  "責務": "上限件数の既存一覧を作る",
  "処理": "重複しないホスト名 n 件の許可を生成する",
  "引数": "n: 件数, prefix: ホスト名の接頭辞",
  "戻り値": "DestinationAllowance の配列"
}
*/
function listOf(n, prefix = "host") {
  return Array.from({ length: n }, (_, i) => makeEntry({ hostname: `${prefix}${i}.example.com` }));
}

// 許可1件の入力の不正値。戻り値は ok:false（期待 reason 指定時）か、例外なしで形の正しい結果であること。
const entryCases = [
  ["hostname が空文字", { hostname: "" }, { ok: false, reason: "wildcard_not_allowed" }],
  ["hostname が100万文字", { hostname: "a".repeat(1_000_000) }, null],
  ["hostname が大文字", { hostname: "EXAMPLE.COM" }, { ok: true }],
  ["hostname がワイルドカード", { hostname: "*.example.com" }, { ok: false, reason: "wildcard_not_allowed" }],
  ["hostname が数値", { hostname: 123 }, null],
  ["hostname が null", { hostname: null }, null],
  ["hostname が undefined", { hostname: undefined }, null],
  ["hostname が配列", { hostname: ["example.com"] }, null],
  ["hostname がオブジェクト", { hostname: {} }, null],
  ["hostname が __proto__", { hostname: "__proto__" }, { ok: true }],
  ["expiresAtMs が NaN", { expiresAtMs: NaN }, null],
  ["expiresAtMs が Infinity", { expiresAtMs: Infinity }, { ok: false, reason: "expiry_too_long" }],
  ["expiresAtMs が -Infinity", { expiresAtMs: -Infinity }, { ok: false, reason: "already_expired" }],
  ["expiresAtMs が文字列", { expiresAtMs: "9999999999" }, null],
  ["expiresAtMs が null", { expiresAtMs: null }, null],
  ["expiresAtMs が小数", { expiresAtMs: NOW + 1000.5 }, { ok: true }],
  ["expiresAtMs が負の数", { expiresAtMs: -5 }, { ok: false, reason: "already_expired" }],
  ["expiresAtMs が現在時刻ちょうど", { expiresAtMs: NOW }, { ok: false, reason: "already_expired" }],
  ["expiresAtMs が現在+1ms", { expiresAtMs: NOW + 1 }, { ok: true }],
  ["expiresAtMs が上限ちょうど(現在+24h)", { expiresAtMs: NOW + DAY }, { ok: true }],
  ["expiresAtMs が上限+1ms", { expiresAtMs: NOW + DAY + 1 }, { ok: false, reason: "expiry_too_long" }],
  ["ports が空配列", { ports: [] }, { ok: false, reason: "empty_scope" }],
  ["ports が100万件", { ports: Array(1_000_000).fill(443) }, { ok: true }],
  ["ports が NaN 要素", { ports: [NaN] }, null],
  ["ports が負の数", { ports: [-1] }, null],
  ["ports が小数", { ports: [443.5] }, null],
  ["ports が範囲外(70000)", { ports: [70000] }, null],
  ["ports が null", { ports: null }, null],
  ["ports が数値", { ports: 443 }, null],
  ["ports が文字列", { ports: "443" }, null],
  ["ports がオブジェクト", { ports: {} }, null],
  ["schemes が空配列", { schemes: [] }, { ok: false, reason: "empty_scope" }],
  ["schemes が null", { schemes: null }, null],
  ["schemes が数値", { schemes: 5 }, null],
  ["entry が null", null, null],
  ["entry が undefined", undefined, null],
  ["entry が文字列", "example.com", null],
];

for (const [name, overrides, expected] of entryCases) {
  test(`registerAllowance: 入力 ${name} で例外を投げない`, () => {
    const r = registerAllowance([], makeEntry(overrides), NOW);
    assertRegisterShape(r);
    if (expected && expected.ok === true) assert.equal(r.ok, true);
    if (expected && expected.ok === false) assert.deepEqual(r, expected);
  });
}

// 既存一覧の不正値。
const currentCases = [
  ["current が null", null],
  ["current が undefined", undefined],
  ["current が数値", 5],
  ["current が文字列", "example.com"],
  ["current の要素が null", [null]],
  ["current の要素が数値", [1]],
  ["current の要素が空オブジェクト", [{}]],
  ["current の hostname が __proto__", [makeEntry({ hostname: "__proto__" })]],
];

for (const [name, current] of currentCases) {
  test(`registerAllowance: ${name} で例外を投げない`, () => {
    assertRegisterShape(registerAllowance(current, makeEntry({}), NOW));
  });
}

test("registerAllowance: 上限ちょうど（既存999件＋新規1件=1000件）は登録できる", () => {
  const r = registerAllowance(listOf(MAX_ENTRIES - 1), makeEntry({ hostname: "new.example.com" }), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.allowances.length, MAX_ENTRIES);
});

test("registerAllowance: 上限+1（既存1000件へ新規1件）は allowance_limit で拒否", () => {
  const r = registerAllowance(listOf(MAX_ENTRIES), makeEntry({ hostname: "new.example.com" }), NOW);
  assert.deepEqual(r, { ok: false, reason: "allowance_limit" });
});

test("registerAllowance: 上限到達時の同一ホスト置換は登録できる", () => {
  const current = listOf(MAX_ENTRIES);
  const r = registerAllowance(current, makeEntry({ hostname: "HOST0.example.com" }), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.allowances.length, MAX_ENTRIES);
});

test("registerAllowance: maxEntries=0 と負の値は allowance_limit で拒否", () => {
  assert.deepEqual(registerAllowance([], makeEntry({}), NOW, 0), { ok: false, reason: "allowance_limit" });
  assert.deepEqual(registerAllowance([], makeEntry({}), NOW, -1), { ok: false, reason: "allowance_limit" });
});

test("registerAllowance: maxEntries が NaN でも例外を投げない", () => {
  assertRegisterShape(registerAllowance([], makeEntry({}), NOW, NaN));
});

test("registerAllowance: 入力の既存一覧は変更されない", () => {
  const current = listOf(3);
  const snapshot = JSON.stringify(current);
  registerAllowance(current, makeEntry({ hostname: "HOST1.example.com" }), NOW);
  assert.equal(JSON.stringify(current), snapshot);
});

test("registerAllowance: __proto__ という own キーを持つ入力でプロトタイプを汚染しない", () => {
  const entry = baseEntry();
  Object.defineProperty(entry, "__proto__", { value: { polluted: true }, enumerable: true });
  assertRegisterShape(registerAllowance([], entry, NOW));
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

// findAllowance の入力不正。戻り値は null か一致した許可のいずれかであること。
const findCases = [
  ["allowances が null", [null, "example.com", 443, "https", NOW]],
  ["allowances の要素が null", [[null], "example.com", 443, "https", NOW]],
  ["hostname が null", [[baseEntry()], null, 443, "https", NOW]],
  ["hostname が数値", [[baseEntry()], 123, 443, "https", NOW]],
  ["hostname が空文字", [[baseEntry()], "", 443, "https", NOW]],
  ["hostname が100万文字", [[baseEntry()], "a".repeat(1_000_000), 443, "https", NOW]],
  ["scheme が null", [[baseEntry()], "example.com", 443, null, NOW]],
  ["port が NaN", [[baseEntry()], "example.com", NaN, "https", NOW]],
  ["port が Infinity", [[baseEntry()], "example.com", Infinity, "https", NOW]],
  ["nowMs が NaN", [[baseEntry()], "example.com", 443, "https", NaN]],
  ["期限が現在時刻ちょうど", [[baseEntry()], "example.com", 443, "https", NOW + 3600_000]],
  ["hostname が __proto__", [[makeEntry({ hostname: "__proto__" })], "__proto__", 443, "https", NOW]],
];

for (const [name, args] of findCases) {
  test(`findAllowance: ${name} で例外を投げない`, () => {
    const r = findAllowance(...args);
    assert.ok(r === null || typeof r === "object");
  });
}

test("findAllowance: 期限ちょうどの許可は一致しない（nowMs < expiresAtMs）", () => {
  assert.equal(findAllowance([baseEntry()], "example.com", 443, "https", NOW + 3600_000), null);
});
