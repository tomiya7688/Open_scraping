import test from "node:test";
import assert from "node:assert/strict";
import { extractJsonLd } from "../jsonld-extractor.mjs";

const wrap = (j, attr = 'type="application/ld+json"') => `<script ${attr}>${j}</script>`;

test("単一ブロック", () => {
  const r = extractJsonLd(wrap('{"@type":"Product","name":"a"}'));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].type, "Product");
  assert.equal(r.items[0].data.name, "a");
});

test("複数ブロックは入力順", () => {
  const r = extractJsonLd(wrap('{"@type":"A"}') + "<p>x</p>" + wrap('{"@type":"B"}'));
  assert.deepEqual(r.items.map((i) => i.type), ["A", "B"]);
  assert.deepEqual(r.items.map((i) => i.index), [0, 1]);
});

test("@graph を展開", () => {
  const r = extractJsonLd(wrap('{"@graph":[{"@type":"X"},{"@type":"Y"}]}'));
  assert.deepEqual(r.items.map((i) => i.type), ["X", "Y"]);
});

test("配列の @type", () => {
  const r = extractJsonLd(wrap('{"@type":["A","B"]}'));
  assert.deepEqual(r.items[0].type, ["A", "B"]);
});

test("不正JSONは errors", () => {
  const r = extractJsonLd(wrap("{bad") + wrap('{"@type":"OK"}'));
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].index, 0);
  assert.equal(r.items[0].type, "OK");
});

test("大文字の type 属性と属性順", () => {
  const r = extractJsonLd('<SCRIPT id="a" TYPE="Application/LD+JSON">{"@type":"Z"}</SCRIPT>');
  assert.equal(r.items[0].type, "Z");
});

test("他の script は無視", () => {
  const r = extractJsonLd('<script type="text/javascript">var a=1;</script>');
  assert.deepEqual(r.items, []);
});

test("サイズ上限超過", () => {
  const r = extractJsonLd(wrap('{"@type":"Big"}'), { maxBlockBytes: 5 });
  assert.equal(r.items.length, 0);
  assert.equal(r.errors.length, 1);
});

test("html が不正", () => {
  const r = extractJsonLd(null);
  assert.equal(r.ok, false);
  assert.ok(r.reason);
});
