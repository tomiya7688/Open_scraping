import assert from "node:assert/strict";
import test from "node:test";

import { bytesToRecords, extractKeptIds, recordsToQualityItems } from "../flow-item-bridge.mjs";

test("bytesToRecords: JSON オブジェクトは id 付き項目、それ以外は text になる", () => {
  const json = Buffer.from('{"name":"A"}').toString("base64");
  const plain = new TextEncoder().encode("hello");
  const r = bytesToRecords([{ id: 1, bytes: json }, { id: "b", bytes: plain }]);
  assert.deepEqual(r, { ok: true, records: [{ name: "A", id: 1 }, { id: "b", text: "hello" }] });
});

test("bytesToRecords: 不正入力は reason で失敗する", () => {
  assert.equal(bytesToRecords("x").reason, "items_not_array");
  assert.equal(bytesToRecords([null]).reason, "item_not_object");
  assert.equal(bytesToRecords([{ bytes: "" }]).reason, "missing_id");
  assert.equal(bytesToRecords([{ id: "a" }]).reason, "missing_bytes");
});

test("extractKeptIds: kept を複製して返し、不正入力は失敗する", () => {
  const kept = ["a", "b"];
  const r = extractKeptIds({ kept });
  assert.deepEqual(r, { ok: true, ids: ["a", "b"] });
  assert.notEqual(r.ids, kept);
  assert.equal(extractKeptIds(null).reason, "result_not_object");
  assert.equal(extractKeptIds({}).reason, "kept_not_array");
});

test("recordsToQualityItems: text を優先し、無ければ name を使う", () => {
  const r = recordsToQualityItems([{ id: "a", text: "T", name: "N" }, { id: "b", name: "N" }]);
  assert.deepEqual(r, { ok: true, items: [{ id: "a", text: "T" }, { id: "b", text: "N" }] });
  assert.equal(recordsToQualityItems({}).reason, "records_not_array");
  assert.equal(recordsToQualityItems([1]).reason, "record_not_object");
  assert.equal(recordsToQualityItems([{ name: "x" }]).reason, "missing_id");
  assert.equal(recordsToQualityItems([{ id: "a" }]).reason, "missing_text");
});
