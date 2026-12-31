import { spawnSync } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { requirePrettierExtension } from "./formatter-support.mjs";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const args = process.argv.slice(2);
const check = args[0] === "--check";
const paths = check ? args.slice(1) : args;

if (!paths.length || paths.some((path) => path.startsWith("-"))) {
  console.error("Provide explicit repository file paths.");
  process.exit(1);
}

const files = [];
for (const path of paths) {
  requirePrettierExtension(path);
  const file = await realpath(resolve(root, path));
  requirePrettierExtension(file);
  const rel = relative(root, file);
  if (
    !rel ||
    rel === ".." ||
    rel.startsWith(".." + sep) ||
    isAbsolute(rel) ||
    !(await stat(file)).isFile()
  ) {
    throw Error("Expected a regular file within the repository: " + path);
  }
  files.push(file);
}

const prettier = fileURLToPath(
  new URL("../node_modules/prettier/bin/prettier.cjs", import.meta.url),
);
const result = spawnSync(
  process.execPath,
  [prettier, check ? "--check" : "--write", ...files],
  {
    cwd: root,
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
