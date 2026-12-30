import assert from "node:assert/strict";
import test from "node:test";

import { planChunks } from "../video-chunk-planner.mjs";

/*
{
  "責務": { "segmentsOf": "index 0 から始まる連番のセグメント配列を作る" },
  "処理": [ "count 個のセグメントを作る", "duration_ms と bytes は引数の値を全件に使う" ],
  "引数": { "count": "件数", "durationMs": "各セグメントの長さ（ミリ秒）", "bytes": "各セグメントのバイト数" },
  "戻り値": { "result": "[{ index, duration_ms, bytes }] の配列" }
}
*/
function segmentsOf(count, durationMs = 10000, bytes = 100) {
  return Array.from({ length: count }, (_, index) => ({ index, duration_ms: durationMs, bytes }));
}

test("既定のチャンク長 60000ms でまとめ、推定バイト数を合計する", () => {
  // 10 秒 × 6 件 = 60 秒ちょうどで 1 チャンク、7 件目から次のチャンク
  const r = planChunks({ segments: segmentsOf(7) });
  assert.deepEqual(r, {
    ok: true,
    value: {
      chunks: [
        { start_index: 0, end_index: 5, estimated_bytes: 600 },
        { start_index: 6, end_index: 6, estimated_bytes: 100 }
      ]
    }
  });
});

test("chunk_size_ms を指定するとその長さで切る", () => {
  const r = planChunks({ segments: segmentsOf(4), chunk_size_ms: 20000 });
  assert.deepEqual(r.value.chunks, [
    { start_index: 0, end_index: 1, estimated_bytes: 200 },
    { start_index: 2, end_index: 3, estimated_bytes: 200 }
  ]);
});

test("completed_indexes の index は計画から除き、その位置でチャンクを切る", () => {
  const r = planChunks({ segments: segmentsOf(5), completed_indexes: [1], chunk_size_ms: 60000 });
  assert.deepEqual(r.value.chunks, [
    { start_index: 0, end_index: 0, estimated_bytes: 100 },
    { start_index: 2, end_index: 4, estimated_bytes: 300 }
  ]);
});

test("全件が完了済みなら chunks は空配列になる", () => {
  const r = planChunks({ segments: segmentsOf(3), completed_indexes: [0, 1, 2] });
  assert.deepEqual(r, { ok: true, value: { chunks: [] } });
});

test("segments が空なら chunks は空配列になる", () => {
  assert.deepEqual(planChunks({ segments: [] }), { ok: true, value: { chunks: [] } });
});

test("index の欠けたセグメントは別のチャンクにする", () => {
  const segments = [
    { index: 0, duration_ms: 1000, bytes: 1 },
    { index: 2, duration_ms: 1000, bytes: 2 }
  ];
  const r = planChunks({ segments });
  assert.deepEqual(r.value.chunks, [
    { start_index: 0, end_index: 0, estimated_bytes: 1 },
    { start_index: 2, end_index: 2, estimated_bytes: 2 }
  ]);
});

test("入力の順序が乱れていても index 順に計画する", () => {
  const segments = [
    { index: 1, duration_ms: 1000, bytes: 20 },
    { index: 0, duration_ms: 1000, bytes: 10 }
  ];
  const r = planChunks({ segments });
  assert.deepEqual(r.value.chunks, [{ start_index: 0, end_index: 1, estimated_bytes: 30 }]);
  // 呼び出し元の配列は並べ替えられない
  assert.equal(segments[0].index, 1);
});

test("1 セグメントがチャンク長を超えても単独のチャンクになる", () => {
  const r = planChunks({ segments: [{ index: 0, duration_ms: 900000, bytes: 5 }], chunk_size_ms: 1000 });
  assert.deepEqual(r.value.chunks, [{ start_index: 0, end_index: 0, estimated_bytes: 5 }]);
});

test("chunk_size_ms の範囲外と整数でない値は invalid_chunk_size になる", () => {
  for (const chunk_size_ms of [999, 600001, 1500.5, "60000", 0, -1000, null]) {
    const r = planChunks({ segments: segmentsOf(1), chunk_size_ms });
    assert.deepEqual(r, { ok: false, reason: "invalid_chunk_size" }, String(chunk_size_ms));
  }
});

test("chunk_size_ms の境界値 1000 と 600000 は受け付ける", () => {
  assert.equal(planChunks({ segments: segmentsOf(1), chunk_size_ms: 1000 }).ok, true);
  assert.equal(planChunks({ segments: segmentsOf(1), chunk_size_ms: 600000 }).ok, true);
});

test("segments が 10000 件を超えると too_many_segments になる", () => {
  assert.deepEqual(planChunks({ segments: segmentsOf(10001) }), { ok: false, reason: "too_many_segments" });
  // 上限ちょうどは受け付ける
  assert.equal(planChunks({ segments: segmentsOf(10000) }).ok, true);
});

test("segments が配列でなければ invalid_segments になる", () => {
  assert.deepEqual(planChunks({ segments: {} }), { ok: false, reason: "invalid_segments" });
  assert.deepEqual(planChunks({}), { ok: false, reason: "invalid_segments" });
});

test("セグメントの形式が不正なら invalid_segment になる", () => {
  const broken = [
    null,
    [],
    { index: -1, duration_ms: 1000, bytes: 1 },
    { index: 1.5, duration_ms: 1000, bytes: 1 },
    { index: 0, duration_ms: 0, bytes: 1 },
    { index: 0, duration_ms: "1000", bytes: 1 },
    { index: 0, duration_ms: 1000, bytes: -1 },
    { index: 0, duration_ms: 1000 }
  ];
  for (const segment of broken) {
    assert.deepEqual(planChunks({ segments: [segment] }), { ok: false, reason: "invalid_segment" });
  }
});

test("同じ index が重複すると duplicate_segment_index になる", () => {
  const segments = [
    { index: 0, duration_ms: 1000, bytes: 1 },
    { index: 0, duration_ms: 1000, bytes: 1 }
  ];
  assert.deepEqual(planChunks({ segments }), { ok: false, reason: "duplicate_segment_index" });
});

test("completed_indexes が不正なら invalid_completed_indexes になる", () => {
  assert.deepEqual(planChunks({ segments: segmentsOf(1), completed_indexes: "0" }), {
    ok: false,
    reason: "invalid_completed_indexes"
  });
  assert.deepEqual(planChunks({ segments: segmentsOf(1), completed_indexes: [-1] }), {
    ok: false,
    reason: "invalid_completed_indexes"
  });
});

test("completed_indexes に segments に無い index があっても無視する", () => {
  const r = planChunks({ segments: segmentsOf(2), completed_indexes: [99] });
  assert.deepEqual(r.value.chunks, [{ start_index: 0, end_index: 1, estimated_bytes: 200 }]);
});

test("推定バイト数が安全な整数を超えると estimated_bytes_overflow になる", () => {
  const big = Number.MAX_SAFE_INTEGER;
  const segments = [
    { index: 0, duration_ms: 1000, bytes: big },
    { index: 1, duration_ms: 1000, bytes: 1 }
  ];
  assert.deepEqual(planChunks({ segments }), { ok: false, reason: "estimated_bytes_overflow" });
});

test("inputs がオブジェクトでなければ invalid_input になる", () => {
  for (const inputs of [null, undefined, "x", [], 1]) {
    assert.deepEqual(planChunks(inputs), { ok: false, reason: "invalid_input" });
  }
});

test("入力の検査は大きな入力の走査より前に行う（件数だけで拒否する）", () => {
  // 要素が不正でも件数超過が先に判定される
  const huge = Array.from({ length: 10001 }, () => null);
  assert.deepEqual(planChunks({ segments: huge }), { ok: false, reason: "too_many_segments" });
});
