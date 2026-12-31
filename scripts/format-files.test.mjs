import assert from "node:assert/strict";
import test from "node:test";
import { requirePrettierExtension } from "./formatter-support.mjs";

test("accepts supported source and document extensions", () => {
  for (const path of [
    "a.js",
    "a.mjs",
    "a.ts",
    "a.TSX",
    "a.json",
    "a.md",
    "a.yaml",
    "a.yml",
  ]) {
    assert.doesNotThrow(() => requirePrettierExtension(path));
  }
});

test("rejects files requiring a different formatter", () => {
  for (const path of ["a.py", "a.rs", "a.toml", "Makefile"]) {
    assert.throws(
      () => requirePrettierExtension(path),
      /Unsupported Prettier file.*language-specific formatter/,
    );
  }
});
