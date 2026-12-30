import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { detectRepeats } from "../repeat-record-detector.mjs";

const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const n = (tag, children = []) => ({ tag, attrs: {}, children, text: "" });
const li = () => n("li", [n("a"), n("span")]);

test("繰り返しあり", () => {
  const r = detectRepeats(n("body", [n("ul", [li(), li(), li()])]));
  assert.equal(r.ok, true);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].path, "/body[0]/ul[0]");
  assert.equal(r.regions[0].count, 3);
  assert.equal(r.regions[0].signature, "li(a,span)");
  assert.equal(r.regions[0].records.length, 3);
  assert.equal(r.truncated, false);
});

test("繰り返しなし", () => {
  const r = detectRepeats(n("ul", [n("li", [n("a")]), n("li", [n("b")])]));
  assert.deepEqual(r.regions, []);
});

test("深さ上限で打ち切り", () => {
  const deep = n("ul", [li(), li()]);
  const r = detectRepeats(n("a", [n("b", [deep])]), { maxDepth: 1 });
  assert.equal(r.truncated, true);
  assert.deepEqual(r.regions, []);
});

test("ノード上限で打ち切り", () => {
  const r = detectRepeats(n("ul", [li(), li(), li()]), { maxNodes: 2 });
  assert.equal(r.truncated, true);
  assert.equal(r.visited, 2);
});

test("不正な木は ok:false", () => {
  assert.equal(detectRepeats(null).ok, false);
});

test("manifest は validateComponentManifest で ok", async () => {
  const idx = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");
  const { validateComponentManifest } = await import(pathToFileURL(idx).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const v = validateComponentManifest(manifest);
  assert.equal(v.ok, true, JSON.stringify(v.errors ?? v));
  assert.equal(manifest.contracts[0].operations[0].name, "detect_repeats");
});
