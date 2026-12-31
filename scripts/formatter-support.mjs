import { extname } from "node:path";

const extensions = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".json",
  ".jsonc",
  ".md",
  ".mdx",
  ".yaml",
  ".yml",
]);

export function requirePrettierExtension(path) {
  if (!extensions.has(extname(path).toLowerCase())) {
    throw Error(
      "Unsupported Prettier file: " +
        path +
        ". Use the language-specific formatter.",
    );
  }
}
