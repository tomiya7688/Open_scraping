import assert from "node:assert/strict";
import test from "node:test";

import { validateStageCapacity, STAGE_NAMES } from "../dist/index.js";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/*
{
  "責務": "正常な1段分の設定を作る",
  "処理": "段名を指定し、容量10・メモリ1MiB・待機1000msの値を返す",
  "引数": "stage: 段名",
  "戻り値": "StageCapacityEntry 相当のオブジェクト"
}
*/
function okEntry(stage) {
  return { stage, capacity: 10, max_memory_bytes: MIB, wait_timeout_ms: 1000 };
}

/*
{
  "責務": "4段すべて正常な設定の配列を作る",
  "処理": "STAGE_NAMES の順に okEntry を並べる",
  "引数": "なし",
  "戻り値": "段設定の配列（新規生成）"
}
*/
function allOk() {
  return STAGE_NAMES.map(okEntry);
}

/*
{
  "責務": "validateStageCapacity の戻り値が規定の形かを検証する",
  "処理": "ok が真偽値であること、ok:true なら STAGE_NAMES 順の4件、ok:false なら reason 文字列があることを確認する",
  "引数": "r: validateStageCapacity の戻り値",
  "戻り値": "なし（形が不正なら assert が失敗する）"
}
*/
function assertStageShape(r) {
  assert.equal(typeof r, "object");
  assert.notEqual(r, null);
  assert.equal(typeof r.ok, "boolean");
  if (r.ok) {
    assert.deepEqual(r.value.map((e) => e.stage), [...STAGE_NAMES]);
  } else {
    assert.equal(typeof r.reason, "string");
  }
}

// 配列以外・配列要素の型違い。すべて ok:false になること。
const rejectCases = [
  ["config が undefined", undefined],
  ["config が null", null],
  ["config が数値", 0],
  ["config が文字列", ""],
  ["config がオブジェクト", {}],
  ["config が length を持つオブジェクト", { length: 4 }],
  ["config が空配列", []],
  ["config が要素1件", [okEntry("Discovery")]],
  ["config の要素が null", [null]],
  ["config の要素が undefined", [undefined]],
  ["config の要素が数値", [5]],
  ["config の要素が文字列", ["Discovery"]],
  ["config の要素が配列", [["Discovery"]]],
  ["config の要素が null プロトタイプ", [Object.create(null)]],
  ["stage が数値", [{ ...okEntry("Discovery"), stage: 1 }]],
  ["stage が null", [{ ...okEntry("Discovery"), stage: null }]],
  ["stage が配列", [{ ...okEntry("Discovery"), stage: ["Discovery"] }]],
  ["stage が空オブジェクト", [{ ...okEntry("Discovery"), stage: {} }]],
  ["stage が Symbol", [{ ...okEntry("Discovery"), stage: Symbol("x") }]],
  ["stage が小文字", [{ ...okEntry("Discovery"), stage: "discovery" }]],
  ["stage の前後に空白", [{ ...okEntry("Discovery"), stage: " Discovery " }]],
  ["stage が空文字", [{ ...okEntry("Discovery"), stage: "" }]],
  ["stage が __proto__", [{ ...okEntry("Discovery"), stage: "__proto__" }]],
  ["stage が constructor", [{ ...okEntry("Discovery"), stage: "constructor" }]],
  ["stage が toString", [{ ...okEntry("Discovery"), stage: "toString" }]],
  ["stage が1MBの文字列", [{ ...okEntry("Discovery"), stage: "x".repeat(1024 * 1024) }]],
];

for (const [name, config] of rejectCases) {
  test(`validateStageCapacity: ${name} は ok:false`, () => {
    const r = validateStageCapacity(config);
    assertStageShape(r);
    assert.equal(r.ok, false);
  });
}

// 例外を投げずに形の正しい結果を返すことだけを確認する入力。
const noThrowCases = [
  ["config が100万件の null", () => Array(1_000_000).fill(null)],
  ["config が10万件の同一段（重複）", () => Array.from({ length: 100_000 }, () => okEntry("Discovery"))],
  ["stage が null プロトタイプのオブジェクト", () => [{ ...okEntry("Discovery"), stage: Object.create(null) }]],
  ["stage が toString で例外を投げるオブジェクト", () => [{ ...okEntry("Discovery"), stage: { toString() { throw new Error("boom"); } } }]],
  ["stage の getter が例外を投げる", () => {
    const e = okEntry("Discovery");
    Object.defineProperty(e, "stage", { get() { throw new Error("boom"); }, enumerable: true });
    return [e];
  }],
];

for (const [name, make] of noThrowCases) {
  test(`validateStageCapacity: ${name} で例外を投げない`, () => {
    assertStageShape(validateStageCapacity(make()));
  });
}

// 項目ごとの境界値。[値, 期待 ok]
const boundaryCases = {
  capacity: [
    [0, false],
    [1, true],
    [100000, true],
    [100001, false],
    [-1, false],
    [1.5, false],
    [NaN, false],
    [Infinity, false],
    [-Infinity, false],
    ["10", false],
    [null, false],
    [[10], false],
    [{}, false],
    [true, false],
    [Number.MAX_SAFE_INTEGER, false],
  ],
  max_memory_bytes: [
    [MIB - 1, false],
    [MIB, true],
    [16 * GIB, true],
    [16 * GIB + 1, false],
    [MIB + 0.5, false],
    [NaN, false],
    ["1048576", false],
    [Infinity, false],
  ],
  wait_timeout_ms: [
    [0, false],
    [1, true],
    [3600000, true],
    [3600001, false],
    [1.0000001, false],
    [NaN, false],
    [Infinity, false],
    [undefined, false],
  ],
};

for (const [key, cases] of Object.entries(boundaryCases)) {
  for (const [value, expectOk] of cases) {
    test(`validateStageCapacity: ${key} = ${String(value)} は ok:${expectOk}`, () => {
      const config = allOk();
      config[0] = { ...config[0], [key]: value };
      const r = validateStageCapacity(config);
      assertStageShape(r);
      assert.equal(r.ok, expectOk);
    });
  }
}

test("validateStageCapacity: 項目が欠けている段は ok:false", () => {
  const config = allOk();
  delete config[1].capacity;
  assert.equal(validateStageCapacity(config).ok, false);
});

test("validateStageCapacity: __proto__ キーに値がある段は own プロパティが無いので ok:false", () => {
  const entry = JSON.parse('{"stage":"Discovery","__proto__":{"capacity":5,"max_memory_bytes":1048576,"wait_timeout_ms":1000}}');
  const config = [entry, okEntry("Fetch"), okEntry("Store"), okEntry("Export")];
  const r = validateStageCapacity(config);
  assertStageShape(r);
  assert.equal(r.ok, false);
});

test("validateStageCapacity: 余分なキーは捨てられ、正規化結果は4項目だけ", () => {
  const config = allOk().map((e) => ({ ...e, extra: "x", __secret: true }));
  const r = validateStageCapacity(config);
  assert.equal(r.ok, true);
  for (const e of r.value) assert.deepEqual(Object.keys(e).sort(), ["capacity", "max_memory_bytes", "stage", "wait_timeout_ms"]);
});

test("validateStageCapacity: 4段を逆順で渡しても STAGE_NAMES 順に正規化される", () => {
  const r = validateStageCapacity(allOk().reverse());
  assert.equal(r.ok, true);
  assertStageShape(r);
});

test("validateStageCapacity: 同じ段を重複させると段名重複で ok:false", () => {
  const config = [...allOk(), okEntry("Fetch")];
  const r = validateStageCapacity(config);
  assert.equal(r.ok, false);
  assert.match(r.reason, /重複/);
});
