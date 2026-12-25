import assert from "node:assert/strict";
import test from "node:test";

import { planChunks } from "../video-chunk-planner.mjs";

// 目的: inputs が null・配列・非オブジェクトの時に invalid_input を返すこと
test("inputs が null・配列・非オブジェクトなら invalid_input を返す", () => {
  for (const inputs of [null, undefined, [], "x", 3]) {
    const r = planChunks(inputs);
    assert.equal(r.ok, false, String(inputs));
    assert.equal(r.reason, "invalid_input", String(inputs));
  }
});

// 目的: segments が配列でない、または 10001 件の時に拒否されること
test("segments の型違いと件数超過を拒否する", () => {
  assert.equal(planChunks({ segments: null }).reason, "invalid_segments");
  assert.equal(planChunks({ segments: { 0: {} } }).reason, "invalid_segments");
  const many = Array.from({ length: 10_001 }, (_, i) => ({ index: i, duration_ms: 1, bytes: 1 }));
  assert.equal(planChunks({ segments: many }).reason, "too_many_segments");
});

// 目的: セグメントの要素が null・負の index・小数・文字列の bytes・0 の duration の時に invalid_segment を返すこと
test("セグメント要素の値が不正なら invalid_segment を返す", () => {
  const bad = [
    null,
    { index: -1, duration_ms: 1, bytes: 1 },
    { index: 1.5, duration_ms: 1, bytes: 1 },
    { index: 0, duration_ms: 1, bytes: "1" },
    { index: 0, duration_ms: 0, bytes: 1 },
  ];
  for (const seg of bad) {
    const r = planChunks({ segments: [seg] });
    assert.equal(r.ok, false, JSON.stringify(seg));
    assert.equal(r.reason, "invalid_segment", JSON.stringify(seg));
  }
});

// 目的: 同じ index が 2 回ある時は duplicate_segment_index を返すこと
test("同じ index の重複を拒否する", () => {
  const segments = [
    { index: 0, duration_ms: 1, bytes: 1 },
    { index: 0, duration_ms: 1, bytes: 1 },
  ];
  assert.equal(planChunks({ segments }).reason, "duplicate_segment_index");
});

// 目的: チャンク長が範囲外・非整数・文字列の時に例外にならず ok:false を返すこと
test("チャンク長の範囲外や型違いを拒否する", () => {
  const segments = [{ index: 0, duration_ms: 1, bytes: 1 }];
  for (const chunk_size_ms of [0, 999, 600_001, NaN, "60000", 1.5, Infinity]) {
    const r = planChunks({ segments, chunk_size_ms });
    assert.equal(r.ok, false, String(chunk_size_ms));
  }
});

// 目的: completed_indexes が配列でない、または負の値を含む時に拒否し、null は省略扱いにすること
test("completed_indexes の不正な値を拒否し null は省略扱いにする", () => {
  const segments = [{ index: 0, duration_ms: 1, bytes: 1 }];
  assert.equal(planChunks({ segments, completed_indexes: 5 }).ok, false);
  assert.equal(planChunks({ segments, completed_indexes: [-1] }).ok, false);
  assert.equal(planChunks({ segments, completed_indexes: null }).ok, true);
});

// 目的: 推定バイト数の合計が安全な整数の上限を超えたら estimated_bytes_overflow を返すこと
test("推定バイト数が安全な整数を超えたら拒否する", () => {
  const segments = [
    { index: 0, duration_ms: 1, bytes: Number.MAX_SAFE_INTEGER },
    { index: 1, duration_ms: 1, bytes: 1 },
  ];
  const r = planChunks({ segments });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "estimated_bytes_overflow");
});

// 目的: 1 万件の大きな区間（それぞれがチャンク長を超える）でも例外なく 1 万個のチャンクになること
test("1 万件の区間を 1 万個のチャンクに分ける", () => {
  const segments = Array.from({ length: 10_000 }, (_, i) => ({ index: i, duration_ms: 600_000, bytes: 1 }));
  const r = planChunks({ segments, chunk_size_ms: 600_000 });
  assert.equal(r.ok, true);
  assert.equal(r.value.chunks.length, 10_000);
});
