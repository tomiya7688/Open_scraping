import assert from "node:assert/strict";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { appendJournalEvent, loadJournalFile } from "../dist/index.js";

const ev = (seq, kind = "started") => ({ seq, node_id: `n${seq}`, at: 1000 + seq, kind });

async function withDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "journal-file-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("追記して読み戻すと同じ列になる", async () => {
  await withDir(async (dir) => {
    const f = join(dir, "j.jsonl");
    const events = [ev(1), ev(2, "completed"), ev(3)];
    for (const e of events) await appendJournalEvent(f, e);
    const r = await loadJournalFile(f);
    assert.deepEqual(r, { ok: true, events, truncated: false });
  });
});

test("ファイルが無ければ空", async () => {
  await withDir(async (dir) => {
    const r = await loadJournalFile(join(dir, "none.jsonl"));
    assert.deepEqual(r, { ok: true, events: [], truncated: false });
  });
});

test("最後の行が切れていれば truncated で残りは読める", async () => {
  await withDir(async (dir) => {
    const f = join(dir, "j.jsonl");
    await appendJournalEvent(f, ev(1));
    await appendJournalEvent(f, ev(2));
    await appendFile(f, '{"seq":3,"node_id":"n3"', "utf8");
    const r = await loadJournalFile(f);
    assert.deepEqual(r, { ok: true, events: [ev(1), ev(2)], truncated: true });
  });
});

test("途中の行が壊れていれば拒否される", async () => {
  await withDir(async (dir) => {
    const f = join(dir, "j.jsonl");
    await writeFile(f, `${JSON.stringify(ev(1))}\nbroken\n${JSON.stringify(ev(3))}\n`, "utf8");
    const r = await loadJournalFile(f);
    assert.deepEqual(r, { ok: false, reason: "corrupt_line", line: 2 });
  });
});
