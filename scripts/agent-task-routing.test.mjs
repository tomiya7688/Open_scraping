import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  validateLocalTaskLink,
  validateTaskRouting,
} from "./agent-task-routing.mjs";

const table = [
  "## タスク別の参照先",
  "| 作業 | 設計・契約 | 実装 | テスト |",
  "| --- | --- | --- | --- |",
  "| task | [design](docs/a.md) | [source](src/a.ts) | [test](test/a.mjs) |",
  "## 探索と検証",
].join("\n");

test("validates only the task routing section", () => {
  assert.deepEqual(
    validateTaskRouting("| unrelated |\n" + table + "\n| another |"),
    [],
  );
});

test("rejects missing or malformed task tables", () => {
  for (const input of [
    "",
    table.replace("設計・契約", "other"),
    table.replace("| --- |", "| -- |"),
    table.replace(/^\| task.*$/m, ""),
    table.replace("[source](src/a.ts)", "[source](src/a.ts"),
    table.replace("[source](src/a.ts)", "missing"),
    table.replace("[source](src/a.ts)", "[source](https://example.com)"),
    table.replace("[source](src/a.ts)", "[source](#section)"),
    table.replace("| task", "task"),
    table + "\n## タスク別の参照先",
  ]) {
    assert.ok(validateTaskRouting(input).length > 0, input);
  }
});

test("task links resolve only to files inside the repository", async () => {
  const base = await mkdtemp(
    join(dirname(fileURLToPath(import.meta.url)), ".routing-test-"),
  );
  try {
    const root = join(base, "repo");
    const outside = join(base, "outside");
    await mkdir(root);
    await mkdir(outside);
    await writeFile(join(root, "source.ts"), "source");
    await writeFile(join(outside, "source.ts"), "outside");
    await symlink(outside, join(root, "linked"), "junction");
    await validateLocalTaskLink(root, "source.ts");
    await assert.rejects(validateLocalTaskLink(root, "."));
    await assert.rejects(validateLocalTaskLink(root, "../outside/source.ts"));
    await assert.rejects(validateLocalTaskLink(root, "linked/source.ts"));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
