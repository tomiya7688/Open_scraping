import assert from "node:assert/strict";
import test from "node:test";

import { planDatasetLayout } from "../dataset-layout.mjs";

const base = {
  name: "news_2026-ok",
  version: 2,
  records: [{ id: 1, text: "a" }, { id: 2, text: "b" }],
  sourceUrls: ["https://example.com/a"],
  snapshotAt: "2026-12-19T00:00:00Z"
};

test("4ファイルの配置と種別を返す", () => {
  const r = planDatasetLayout(base);
  assert.equal(r.ok, true);
  assert.deepEqual(r.files.map(({ file, kind }) => [file, kind]), [
    ["data.jsonl", "body"],
    ["sources.json", "sources"],
    ["version.json", "version"],
    ["snapshot.json", "snapshot"]
  ]);
});

test("本体はレコードごとに1行のJSONLになる", () => {
  const body = planDatasetLayout(base).files[0].content;
  assert.equal(body, '{"id":1,"text":"a"}\n{"id":2,"text":"b"}\n');
  assert.equal(planDatasetLayout({ ...base, records: [] }).files[0].content, "");
});

test("出典・版・スナップショットの内容を文字列で返す", () => {
  const files = Object.fromEntries(
    planDatasetLayout(base).files.filter((f) => f.kind !== "body").map((f) => [f.kind, JSON.parse(f.content)])
  );
  assert.deepEqual(files.sources, { sources: ["https://example.com/a"] });
  assert.deepEqual(files.version, { name: "news_2026-ok", version: 2 });
  assert.deepEqual(files.snapshot, { snapshot_at: "2026-12-19T00:00:00Z" });
});

test("sourceUrls省略時は空配列、snapshotAtはnullを許可", () => {
  const r = planDatasetLayout({ name: "x", version: 1, records: [], snapshotAt: null });
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(r.files[1].content), { sources: [] });
  assert.deepEqual(JSON.parse(r.files[3].content), { snapshot_at: null });
});

test("不正な名前は invalid_name で拒否する", () => {
  for (const name of ["", "a b", "a/b", "a\\b", "..", "../x", "a..b", "日本語", "a.b", undefined, 3]) {
    assert.deepEqual(planDatasetLayout({ ...base, name }), { ok: false, reason: "invalid_name" }, String(name));
  }
});

test("英数字・ハイフン・アンダースコアの名前は許可する", () => {
  assert.equal(planDatasetLayout({ ...base, name: "ABC-xyz_09" }).ok, true);
});

test("版は正の整数のみ許可する", () => {
  for (const version of [0, -1, 1.5, "1", NaN, Infinity, null, undefined]) {
    assert.deepEqual(planDatasetLayout({ ...base, version }), { ok: false, reason: "invalid_version" }, String(version));
  }
  assert.equal(planDatasetLayout({ ...base, version: 1 }).ok, true);
});

test("records・sourceUrls・snapshotAtの型違反を拒否する", () => {
  assert.deepEqual(planDatasetLayout({ ...base, records: "x" }), { ok: false, reason: "invalid_records" });
  assert.deepEqual(planDatasetLayout({ ...base, sourceUrls: [1] }), { ok: false, reason: "invalid_source_urls" });
  assert.deepEqual(planDatasetLayout({ ...base, sourceUrls: "https://x" }), { ok: false, reason: "invalid_source_urls" });
  assert.deepEqual(planDatasetLayout({ ...base, snapshotAt: 20261219 }), { ok: false, reason: "invalid_snapshot_at" });
});

test("同じ入力には同じ計画を返し、引数を変更しない", () => {
  const input = structuredClone(base);
  const a = planDatasetLayout(input);
  const b = planDatasetLayout(input);
  assert.deepEqual(a, b);
  assert.deepEqual(input, base);
});
