# ダウンロードの間隔・取得元記録部品（開発版 v0.1）

同一ホストへの次回要求の許可時刻を計算し、取得元の記録を新しい配列として返す純粋な判定部品です（Issue #25 の判定部分）。

## 仕様

- `nextAllowedAt({ host, lastRequestAt, minIntervalMs, nowMs })`
  - 前回要求が無い（`null` または `undefined`）場合は `nowMs` をすぐ許可します。
  - 前回要求がある場合は `max(nowMs, lastRequestAt + minIntervalMs)` を許可時刻とします。
  - 成功時 `{ ok: true, allowedAt, waitMs }`、失敗時 `{ ok: false, reason }` を返します。
- `recordRequest(log, { url, requestedAt, status })`
  - `url` が http/https の絶対URLである場合、`{ url, host, requestedAt, status }` を末尾に足した新しい配列を `{ ok: true, log }` で返します。
  - `host` は URL のホスト名を小文字化したものです（ポート番号は含みません）。
  - 引数の配列と項目は変更しません。
  - `status` は 100〜599 の整数、または応答が無い場合の `null` です。
- 時計は引数で受け取ります。`Date.now` は呼びません。
- 不正な引数は例外にせず `reason` で返します（`host_invalid`, `min_interval_invalid`, `now_invalid`, `last_request_at_invalid`, `log_not_array`, `entry_not_object`, `url_invalid`, `url_scheme_unsupported`, `requested_at_invalid`, `status_invalid`）。
- Node標準のみを使います。通信・ファイル書込はありません。

## 注意

- `nextAllowedAt` の `host` は検証のみに使い、計算には使いません。ホストごとの `lastRequestAt` は呼び出し側が渡します。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/download-pacing/test/*.test.mjs`
