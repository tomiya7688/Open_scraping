import assert from "node:assert/strict";
import test from "node:test";

import { projectRecords } from "../record-projector.mjs";

test("ID に一致する項目だけを元の順序で返す", () => {
  const records = [{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "c", v: 3 }];
  const r = projectRecords(records, ["c", "a"]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.selected, [{ id: "a", v: 1 }, { id: "c", v: 3 }]);
  assert.deepEqual(r.missing, []);
});

test("records に無い ID は missing に列挙され、全体は失敗にしない", () => {
  const r = projectRecords([{ id: "a" }], ["x", "a", "y"]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.selected, [{ id: "a" }]);
  assert.deepEqual(r.missing, ["x", "y"]);
});

test("missing は重複を除き ids の順序を保つ", () => {
  const r = projectRecords([{ id: 1 }], [9, 8, 9]);
  assert.deepEqual(r.missing, [9, 8]);
});

test("ids の重複で項目が二重に入らない", () => {
  const r = projectRecords([{ id: "a" }, { id: "b" }], ["b", "b", "a"]);
  assert.deepEqual(r.selected, [{ id: "a" }, { id: "b" }]);
});

test("idField を指定すると、その名前のフィールドで照合する", () => {
  const records = [{ key: "k1", id: "zz" }, { key: "k2" }];
  const r = projectRecords(records, ["k2"], { idField: "key" });
  assert.deepEqual(r.selected, [{ key: "k2" }]);
  assert.deepEqual(r.missing, []);
});

test("数値 ID と文字列 ID は別物として扱う", () => {
  const r = projectRecords([{ id: 1 }, { id: "1" }], ["1"]);
  assert.deepEqual(r.selected, [{ id: "1" }]);
});

test("records が配列でなければ reason 付きで失敗する", () => {
  assert.deepEqual(projectRecords({ id: "a" }, ["a"]), { ok: false, reason: "records_not_array" });
  assert.deepEqual(projectRecords(null, []), { ok: false, reason: "records_not_array" });
});

test("ids が配列でなければ reason 付きで失敗する", () => {
  assert.deepEqual(projectRecords([], "a"), { ok: false, reason: "ids_not_array" });
  assert.deepEqual(projectRecords([], undefined), { ok: false, reason: "ids_not_array" });
});

test("不正な項目と不正な ID は例外にせず選ばれない", () => {
  const records = [null, "x", { v: 1 }, { id: null }, { id: "ok" }];
  const r = projectRecords(records, ["ok", null, { id: "ok" }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.selected, [{ id: "ok" }]);
  assert.equal(r.missing.length, 2);
});

test("入力配列を変更しない", () => {
  const records = [{ id: "a" }, { id: "b" }];
  const ids = ["b"];
  projectRecords(records, ids);
  assert.deepEqual(records, [{ id: "a" }, { id: "b" }]);
  assert.deepEqual(ids, ["b"]);
});
