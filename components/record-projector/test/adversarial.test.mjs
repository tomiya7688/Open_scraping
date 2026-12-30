import assert from "node:assert/strict";
import test from "node:test";

import { projectRecords } from "../record-projector.mjs";

// 目的: records が配列でない時は records_not_array、ids が配列でない時は ids_not_array を返すこと
test("records と ids が配列でなければ理由付きで失敗", () => {
  for (const records of [null, "abc", { length: 0 }, 42]) {
    assert.deepEqual(projectRecords(records, []), { ok: false, reason: "records_not_array" });
  }
  for (const ids of [null, "1", 1, {}]) {
    assert.deepEqual(projectRecords([], ids), { ok: false, reason: "ids_not_array" });
  }
});

// 目的: options が null の時も例外を投げず、既定の id フィールドで照合できること
test("options が null でも例外なく既定の id で動く", () => {
  const r = projectRecords([{ id: 1 }], [1], null);
  assert.deepEqual(r, { ok: true, selected: [{ id: 1 }], missing: [] });
});

// 目的: ID は型まで一致して照合されること（"1" と 1 は別物として扱い、一致しなければ選ばず missing に入れる）
test("ID は型まで一致して照合される", () => {
  assert.deepEqual(projectRecords([{ id: 1 }], ["1"]), { ok: true, selected: [], missing: ["1"] });
  assert.deepEqual(projectRecords([{ id: "1" }], [1]), { ok: true, selected: [], missing: [1] });
});

// 目的: ids に ID として使えない値（null・オブジェクト・真偽値）があれば missing にそのまま入り、ID の重複は1回にまとめること
test("ids の不正な型は missing に入り、重複は1回だけ列挙される", () => {
  const obj = {};
  const r = projectRecords([{ id: 1 }], [null, obj, true, 1, 9, 9]);
  assert.deepEqual(r.selected, [{ id: 1 }]);
  assert.deepEqual(r.missing, [null, obj, true, 9]);
});

// 目的: records の不正な要素（null・数値・文字列・id の無いもの・id が文字列・数値でないもの）は選ばれず、例外も起きないこと
test("records の不正な要素は選ばれない", () => {
  const records = [null, 5, "x", {}, { id: null }, { id: {} }, { id: 2 }];
  const r = projectRecords(records, [2, 5]);
  assert.deepEqual(r.selected, [{ id: 2 }]);
  assert.deepEqual(r.missing, [5]);
});

// 目的: idField が文字列でなければ既定の "id" を使い、文字列で指定された時はその名前で照合すること
test("idField の指定が不正なら既定の id を使う", () => {
  const records = [{ id: 1, key: "a" }];
  assert.deepEqual(projectRecords(records, ["a"], { idField: "key" }).selected, [{ id: 1, key: "a" }]);
  assert.deepEqual(projectRecords(records, [1], { idField: 5 }).selected, [{ id: 1, key: "a" }]);
});

// 目的: 10万件の入力でも全件を照合し、入力の配列を変更しないこと（規模と副作用）
test("10万件を照合し入力を変更しない", () => {
  const records = Array.from({ length: 100_000 }, (_, i) => ({ id: i }));
  const snapshot = JSON.stringify(records);
  const ids = Array.from({ length: 100_000 }, (_, i) => i);
  const r = projectRecords(records, ids);
  assert.equal(r.selected.length, 100_000);
  assert.deepEqual(r.missing, []);
  assert.equal(JSON.stringify(records), snapshot);
});
