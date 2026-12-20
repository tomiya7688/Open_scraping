/*
{
  "責務": "長時間動画のセグメント一覧から、未完了のチャンク計画（開始・終了 index と推定バイト数）を作る（純粋関数）",
  "処理": "入力を検査し、index 順に並べ替える。完了済みの index は読み飛ばし、連続する未完了セグメントを chunk_size_ms 以内でまとめる。完了済み・index の欠け・上限超えでチャンクを切る",
  "引数": "inputs: { segments: [{ index, duration_ms, bytes }], completed_indexes: 完了済み index の配列（省略可）, chunk_size_ms: チャンク長の上限（省略時は 60000、1000〜600000 の整数）}",
  "戻り値": "成功 { ok: true, value: { chunks: [{ start_index, end_index, estimated_bytes }] } }。失敗 { ok: false, reason }",
  "補足": [
    "ネットワーク・ファイル書込みは行わない",
    "1 セグメントは分割しない。chunk_size_ms より長いセグメントは単独のチャンクになる",
    "completed_indexes にあって segments に無い index は無視する"
  ]
}
*/

// 既定のチャンク長（ミリ秒）
const DEFAULT_CHUNK_SIZE_MS = 60000;
// チャンク長の下限（ミリ秒）
const MIN_CHUNK_SIZE_MS = 1000;
// チャンク長の上限（ミリ秒）
const MAX_CHUNK_SIZE_MS = 600000;
// 1 回の計画で扱うセグメント数の上限
const MAX_SEGMENTS = 10000;

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード（小文字の英字と下線）" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "isNonNegativeInteger": "値が 0 以上の安全な整数かを判定する" },
  "処理": [ "Number.isSafeInteger で整数かを見て、0 以上かを確かめる" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "0 以上の安全な整数なら true" }
}
*/
function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/*
{
  "責務": { "normalizeSegments": "セグメント配列を検査し、index 順に並べた複製を作る" },
  "処理": [
    "配列でなければ invalid_segments にする",
    "件数が上限を超えたら too_many_segments にする",
    "各要素の index・duration_ms・bytes を検査し、index の重複を拒否する",
    "index の昇順に並べ替えた新しい配列を返す"
  ],
  "引数": { "segments": "入力のセグメント配列" },
  "戻り値": { "result": "成功 { ok: true, value: [{ index, duration_ms, bytes }] }。失敗 { ok: false, reason }" },
  "エラー": {
    "invalid_segments": "配列でない",
    "too_many_segments": "10000 件を超える",
    "invalid_segment": "要素がオブジェクトでない、または index・bytes が 0 以上の整数でない、duration_ms が正の整数でない",
    "duplicate_segment_index": "同じ index が 2 回以上ある"
  },
  "補足": [ "件数の検査は要素の検査より先に行い、大きな入力を走査しない" ]
}
*/
function normalizeSegments(segments) {
  if (!Array.isArray(segments)) return fail("invalid_segments");
  if (segments.length > MAX_SEGMENTS) return fail("too_many_segments");

  // 重複検査用の index 集合
  const seen = new Set();
  const normalized = [];
  for (const segment of segments) {
    if (segment === null || typeof segment !== "object" || Array.isArray(segment)) {
      return fail("invalid_segment");
    }
    const { index, duration_ms: durationMs, bytes } = segment;
    if (!isNonNegativeInteger(index) || !Number.isSafeInteger(durationMs) || durationMs <= 0 || !isNonNegativeInteger(bytes)) {
      return fail("invalid_segment");
    }
    if (seen.has(index)) return fail("duplicate_segment_index");
    seen.add(index);
    normalized.push({ index, duration_ms: durationMs, bytes });
  }
  // 元の配列を変えないように、並べ替えは複製に対して行う
  normalized.sort((a, b) => a.index - b.index);
  return { ok: true, value: normalized };
}

/*
{
  "責務": { "normalizeCompleted": "完了済み index の配列を検査し、検索用の集合にする" },
  "処理": [ "省略（undefined・null）なら空集合にする", "配列でなければ拒否する", "各要素が 0 以上の整数かを確かめ、集合にする" ],
  "引数": { "completed": "完了済み index の配列（省略可）" },
  "戻り値": { "result": "成功 { ok: true, value: Set<number> }。失敗 { ok: false, reason }" },
  "エラー": { "invalid_completed_indexes": "配列でない、または要素が 0 以上の整数でない" }
}
*/
function normalizeCompleted(completed) {
  if (completed === undefined || completed === null) return { ok: true, value: new Set() };
  if (!Array.isArray(completed)) return fail("invalid_completed_indexes");
  for (const index of completed) {
    if (!isNonNegativeInteger(index)) return fail("invalid_completed_indexes");
  }
  return { ok: true, value: new Set(completed) };
}

/*
{
  "責務": { "normalizeChunkSize": "チャンク長を検査し、省略時は既定値を補う" },
  "処理": [ "省略（undefined）なら既定値 60000 を返す", "指定時は 1000〜600000 の整数かを確かめる" ],
  "引数": { "value": "入力の chunk_size_ms" },
  "戻り値": { "result": "成功 { ok: true, value: 整数のミリ秒 }。失敗 { ok: false, reason }" },
  "エラー": { "invalid_chunk_size": "整数でない、または 1000 未満・600000 超" }
}
*/
function normalizeChunkSize(value) {
  if (value === undefined) return { ok: true, value: DEFAULT_CHUNK_SIZE_MS };
  if (!Number.isSafeInteger(value) || value < MIN_CHUNK_SIZE_MS || value > MAX_CHUNK_SIZE_MS) {
    return fail("invalid_chunk_size");
  }
  return { ok: true, value };
}

/*
{
  "責務": { "toPlanEntry": "作成中のチャンクを出力用の項目（開始・終了 index と推定バイト数）にする" },
  "処理": [ "内部の集計欄（長さなど）を除き、start_index・end_index・estimated_bytes だけを取り出す" ],
  "引数": { "chunk": "作成中のチャンク { start_index, end_index, duration_ms, estimated_bytes }" },
  "戻り値": { "result": "{ start_index, end_index, estimated_bytes }" }
}
*/
function toPlanEntry(chunk) {
  return {
    start_index: chunk.start_index,
    end_index: chunk.end_index,
    estimated_bytes: chunk.estimated_bytes
  };
}

/*
{
  "責務": "長時間動画の未完了セグメントを、chunk_size_ms 以内の連続したチャンクにまとめた計画を返す（純粋関数）",
  "処理": [
    "inputs がオブジェクトでなければ invalid_input にする",
    "chunk_size_ms・segments・completed_indexes を検査する",
    "segments を index 順に走査し、完了済みの index・index の欠け・チャンク長超えで現在のチャンクを閉じる",
    "各チャンクの開始・終了 index と推定バイト数（bytes の合計）を返す"
  ],
  "引数": {
    "inputs": "{ segments: [{ index, duration_ms, bytes }], completed_indexes: 完了済み index の配列（省略可）, chunk_size_ms: チャンク長の上限（省略可、既定 60000）}"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { chunks: [{ start_index, end_index, estimated_bytes }] } }。失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "invalid_chunk_size": "chunk_size_ms が 1000〜600000 の整数でない",
    "invalid_segments": "segments が配列でない",
    "too_many_segments": "segments が 10000 件を超える",
    "invalid_segment": "セグメントの形式が不正",
    "duplicate_segment_index": "同じ index のセグメントが複数ある",
    "invalid_completed_indexes": "completed_indexes が 0 以上の整数の配列でない",
    "estimated_bytes_overflow": "推定バイト数が安全な整数の範囲を超える"
  },
  "補足": [ "チャンクは完了済みのセグメントを含まない連続した index の範囲になる", "chunks が空配列なら計画すべき未完了は無い" ]
}
*/
export function planChunks(inputs) {
  // 入力がオブジェクトでなければ計画できない
  if (inputs === null || typeof inputs !== "object" || Array.isArray(inputs)) {
    return fail("invalid_input");
  }

  const chunkSize = normalizeChunkSize(inputs.chunk_size_ms);
  if (!chunkSize.ok) return chunkSize;
  const segments = normalizeSegments(inputs.segments);
  if (!segments.ok) return segments;
  const completed = normalizeCompleted(inputs.completed_indexes);
  if (!completed.ok) return completed;

  // 確定したチャンクと、作成中のチャンク（無ければ null）
  const chunks = [];
  let current = null;

  for (const segment of segments.value) {
    // 完了済みのセグメントは含めず、ここで現在のチャンクを閉じる
    if (completed.value.has(segment.index)) {
      if (current !== null) chunks.push(toPlanEntry(current));
      current = null;
      continue;
    }

    // 直前のセグメントに連続し、チャンク長に収まる時だけ同じチャンクに入れる
    const contiguous = current !== null && segment.index === current.end_index + 1;
    const fits = current !== null && current.duration_ms + segment.duration_ms <= chunkSize.value;
    if (contiguous && fits) {
      const bytes = current.estimated_bytes + segment.bytes;
      if (!Number.isSafeInteger(bytes)) return fail("estimated_bytes_overflow");
      current.end_index = segment.index;
      current.duration_ms += segment.duration_ms;
      current.estimated_bytes = bytes;
      continue;
    }

    // 別のチャンクを始める。前のチャンクがあれば確定させる
    if (current !== null) chunks.push(toPlanEntry(current));
    current = {
      start_index: segment.index,
      end_index: segment.index,
      duration_ms: segment.duration_ms,
      estimated_bytes: segment.bytes
    };
  }
  if (current !== null) chunks.push(toPlanEntry(current));

  return { ok: true, value: { chunks } };
}
