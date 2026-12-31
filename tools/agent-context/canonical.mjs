import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const INVARIANTS_PATH = "docs/developer/product-invariants.md";
export const MAX_FILE_BYTES = 256 * 1024;
const ALLOWED = new Set([
  ".md",
  ".mjs",
  ".js",
  ".ts",
  ".json",
  ".yaml",
  ".yml",
]);
const SKIP = new Set([
  ".git",
  "node_modules",
  "dist",
  "coverage",
  ".context",
  ".context-packs",
]);

export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export function safeRepoPath(path) {
  if (
    typeof path !== "string" ||
    !path ||
    path !== path.trim() ||
    path.includes("\\") ||
    path.includes("\0") ||
    isAbsolute(path)
  ) {
    throw Error("Invalid local repository path");
  }
  const parts = path.split("/");
  if (
    parts.some(
      (p) =>
        !p ||
        p === "." ||
        p === ".." ||
        SKIP.has(p.toLowerCase()) ||
        /^\.env(?:\.|$)/i.test(p) ||
        /^(secret|secrets|credentials)$/i.test(p),
    )
  ) {
    throw Error("Blocked local repository path");
  }
  assertNoKnownSecrets(path);
  return path;
}

export function isSourcePath(path) {
  return ALLOWED.has(extname(path).toLowerCase());
}

export function safePath(path) {
  safeRepoPath(path);
  if (!isSourcePath(path)) throw Error("Non-text source path refused");
  return path;
}

export async function readSource(root, path) {
  safePath(path);
  const base = await realpath(root);
  const location = resolve(base, path);
  const status = await lstat(location);
  if (
    !status.isFile() ||
    status.isSymbolicLink() ||
    status.size > MAX_FILE_BYTES
  ) {
    throw Error("File is not an eligible regular text file: " + path);
  }
  const finalPath = await realpath(location);
  const rel = relative(base, finalPath);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw Error("Source escapes repository: " + path);
  }
  safePath(rel.split(sep).join("/"));
  const text = await readFile(finalPath, "utf8");
  if (text.includes("\0")) throw Error("Binary content refused: " + path);
  return text;
}

const INVARIANTS_SHA256 =
  "a2bbe0d2a0b208779c3780d7f62b55707f585926ae24554f3117ffad63cfe22b";

export function invariantSectionFrom(agentsText) {
  const start = /^## 2\. Invariants[^\r\n]*\r?\n/m.exec(agentsText);
  if (!start) throw Error("Product invariants: heading not found");
  const rest = agentsText.slice(start.index + start[0].length);
  const end = /^## [0-9]+\.\s/m.exec(rest);
  if (!end) throw Error("Product invariants: section has no closing heading");
  const literal = agentsText.slice(
    start.index,
    start.index + start[0].length + end.index,
  );
  return literal;
}

export function invariantsFrom(agentsText) {
  const literal = invariantSectionFrom(agentsText);
  const required = [
    "Core is content-agnostic",
    "Concrete processing lives in replaceable components",
    "Host owns execution boundaries",
    "UI is only an API client",
    "Contract compatibility is explicit",
    "DataRef is not payload storage",
    "Never disguise uncertainty or failure",
    "Emergency stop is a mandatory product invariant",
    "Security and user control",
  ];
  if (
    required.some(
      (label) =>
        !literal.split(/\r?\n/).some((line) => line.startsWith("- **" + label)),
    )
  ) {
    throw Error("Product invariants: mandatory constraints have been dropped");
  }
  if (sha256(literal.replace(/\r\n/g, "\n")) !== INVARIANTS_SHA256) {
    throw Error(
      "Product invariants: canonical section differs from reviewed SHA-256",
    );
  }
  return literal;
}

export function assertNoKnownSecrets(text) {
  if (
    /(?:ghp_[a-zA-Z0-9]{20,}|sk-(?:proj-)?[a-zA-Z0-9_-]{20,}|Bearer\s+[a-zA-Z0-9_.-]{24,})/.test(
      text,
    )
  ) {
    throw Error("Possible credential detected: refusing to export context");
  }
}

export function excerpt(text, query, maxLines = 10, maxBytes = 950) {
  const lines = text.split(/\r?\n/);
  const terms = (query.toLowerCase().match(/[\p{L}\p{N}_-]{4,}/gu) ?? []).slice(
    0,
    30,
  );
  let best = 0;
  let high = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].toLowerCase();
    const score =
      terms.filter((x) => line.includes(x)).length * 3 +
      (/^\s*(?:export |##? |test\()/.test(lines[i]) ? 1 : 0);
    if (score > high) {
      best = i;
      high = score;
    }
  }
  function row(index) {
    const prefix = "    L" + (index + 1) + " | ";
    let value = prefix + lines[index] + "\n";
    if (Buffer.byteLength(value) <= maxBytes) return value;
    const suffix = " … [truncated]\n";
    let content = prefix;
    for (const character of lines[index]) {
      if (Buffer.byteLength(content + character + suffix) > maxBytes) break;
      content += character;
    }
    if (Buffer.byteLength(content + suffix) > maxBytes)
      throw Error("Excerpt budget too small");
    return content + suffix;
  }
  let first = best;
  let last = best;
  let value = row(best);
  while (first > 0 && last - first + 1 < maxLines) {
    const previous = row(first - 1);
    if (Buffer.byteLength(previous + value) > maxBytes) break;
    value = previous + value;
    first -= 1;
  }
  while (last + 1 < lines.length && last - first + 1 < maxLines) {
    const next = row(last + 1);
    if (Buffer.byteLength(value + next) > maxBytes) break;
    value += next;
    last += 1;
  }
  return {
    text: value,
    from: first + 1,
    to: last + 1,
    partial:
      first > 0 || last < lines.length - 1 || value.includes("[truncated]"),
  };
}
