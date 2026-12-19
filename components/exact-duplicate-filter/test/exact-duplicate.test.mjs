import assert from "node:assert/strict";
import test from "node:test";

import { detectExactDuplicates } from "../exact-duplicate.mjs";

const b = (s) => Buffer.from(s);

test("同一内容の後者が代表を指す", () => {
  const r = detectExactDuplicates([{ id: "a", bytes: b("x") }, { id: "b", bytes: b("x") }]);
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.duplicates.map(({ id, of }) => ({ id, of })), [{ id: "b", of: "a" }]);
});

test("件数が保たれ順序も維持される", () => {
  const items = [
    { id: 1, bytes: b("p") }, { id: 2, bytes: new Uint8Array(b("q")) },
    { id: 3, bytes: b("p") }, { id: 4, bytes: b("q") }
  ];
  const r = detectExactDuplicates(items);
  assert.equal(r.kept.length + r.duplicates.length, items.length);
  assert.deepEqual(r.kept, [1, 2]);
  assert.deepEqual(r.duplicates.map((d) => d.id), [3, 4]);
});

test("1バイト違えば別物", () => {
  const r = detectExactDuplicates([{ id: "a", bytes: b("abc") }, { id: "b", bytes: b("abd") }]);
  assert.deepEqual(r.kept, ["a", "b"]);
  assert.equal(r.duplicates.length, 0);
});

test("出典が違っても重複になり出典は両方返る", () => {
  const r = detectExactDuplicates([
    { id: "a", bytes: b("x"), sources: ["https://a.example/1"] },
    { id: "b", bytes: b("x"), sources: ["https://b.example/2"] }
  ]);
  assert.equal(r.duplicates.length, 1);
  assert.deepEqual(r.sources.a, ["https://a.example/1", "https://b.example/2"]);
  assert.deepEqual(r.duplicates[0].sources, ["https://b.example/2"]);
});

test("不正入力は例外にならず rejected に入る", () => {
  assert.doesNotThrow(() => detectExactDuplicates(null));
  assert.equal(detectExactDuplicates("x").rejected.length, 1);
  const r = detectExactDuplicates([{ id: "a" }, null, { bytes: b("x") }, { id: "ok", bytes: b("x") }]);
  assert.equal(r.rejected.length, 3);
  assert.deepEqual(r.kept, ["ok"]);
});
