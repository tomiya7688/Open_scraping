# 長時間動画のチャンク計画（開発版 v0.1）

長時間動画のセグメント一覧から、未完了のチャンク（連続したセグメントの束）を計画する内製部品です（Issue #40 相当）。ダウンロードや書込みは行わず、計画だけを返します。

## 要約

- 入力は `segments`、`completed_indexes`（再開用）、`chunk_size_ms`（既定 60000）です。出力は `chunks`（開始・終了 index と推定バイト数）です。
- 完了済みの index は含めません。完了済みの位置や index の欠けでチャンクを切ります。
- ネットワークとファイル書込みはありません（Node 標準ライブラリのみ）。

## 仕様

- `planChunks(inputs)`（`video-chunk-planner.mjs`）は純粋関数です。
- 入力：`segments`（必須、`{ index, duration_ms, bytes }` の配列、10000 件まで）、`completed_indexes`（任意、0 以上の整数の配列）、`chunk_size_ms`（任意、1000〜600000 の整数。既定は 60000）。
- `segments` は index 順に並べ替えて扱います。呼び出し元の配列は変えません。
- チャンクは、連続した index で、長さの合計が `chunk_size_ms` 以内の未完了セグメントの並びです。
- 1 セグメントは分割しません。`chunk_size_ms` より長いセグメントは単独のチャンクになります。
- `estimated_bytes` は、チャンクに含まれるセグメントの `bytes` の合計です。
- `completed_indexes` にあって `segments` に無い index は無視します。

## 出力

```json
{ "chunks": [{ "start_index": 1, "end_index": 2, "estimated_bytes": 200 }] }
```

## 失敗コード（reason）

`invalid_input`、`invalid_chunk_size`、`invalid_segments`、`too_many_segments`、`invalid_segment`、`duplicate_segment_index`、`invalid_completed_indexes`、`estimated_bytes_overflow`。

## Operation

- `plan_chunks`：入力 `segments`・`completed_indexes`・`chunk_size_ms`、出力 `chunks`。

## 既知の制限

- ダウンロード・結合・再試行の制御は行いません。
- 推定バイト数は入力の `bytes` の合計で、実際の転送量とは異なる場合があります。
- Host への登録は、`components/_shared/test/host-invoke.test.mjs` の SAMPLES への 1 件の追加だけです。

## テスト

`node --test components/video-chunk-planner/test/*.test.mjs`
