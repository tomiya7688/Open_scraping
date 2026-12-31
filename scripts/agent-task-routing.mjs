import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

/**
 * Validate the task table independently of other Markdown tables.
 * Link existence is checked by check-agent-instructions.mjs.
 */
export function validateTaskRouting(markdown) {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.flatMap((line, index) =>
    line.trim() === "## タスク別の参照先" ? [index] : [],
  );
  if (headings.length !== 1) return ["Expected one task routing section"];
  const section = [];
  for (const line of lines.slice(headings[0] + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    if (line.trim()) section.push(line.trim());
  }
  const cells = (line) =>
    line?.startsWith("|") && line.endsWith("|")
      ? line
          .slice(1, -1)
          .split("|")
          .map((cell) => cell.trim())
      : [];
  const header = cells(section[0]);
  const expected = ["作業", "設計・契約", "実装", "テスト"];
  if (
    header.length !== expected.length ||
    header.some((cell, i) => cell !== expected[i])
  ) {
    return ["Invalid task routing header"];
  }
  const separator = cells(section[1]);
  if (
    separator.length !== expected.length ||
    separator.some((cell) => !/^:?-{3,}:?$/.test(cell))
  ) {
    return ["Invalid task routing separator"];
  }
  if (section.length < 3) return ["Task routing rows are required"];
  const isLocalFileLink = (cell) => {
    const match = /^\[[^\]\r\n]+\]\(([^()\s]+)\)$/.exec(cell);
    return Boolean(
      match && !/^(?:\/|[a-z][a-z0-9+.-]*:)|[\\?#]/i.test(match[1]),
    );
  };
  const failures = [];
  for (const row of section.slice(2)) {
    const columns = cells(row);
    if (
      columns.length !== 4 ||
      !columns[0] ||
      columns.slice(1).some((cell) => !isLocalFileLink(cell))
    ) {
      failures.push(
        "Task routing row must link design, implementation and test: " + row,
      );
    }
  }
  return failures;
}

export async function validateLocalTaskLink(root, target) {
  const rootPath = await realpath(root);
  const targetPath = await realpath(resolve(rootPath, target));
  const path = relative(rootPath, targetPath);
  if (
    !path ||
    path === ".." ||
    path.startsWith(".." + sep) ||
    isAbsolute(path) ||
    !(await stat(targetPath)).isFile()
  ) {
    throw Error(
      "Task link must resolve to a regular file inside the repository",
    );
  }
}
