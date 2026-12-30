# HLS プレイリスト パーサー（開発版 v0.1）

HLS（m3u8）のテキストを解析する純粋な関数です。Issue #65 の HLS 部分に当たる内製部品です。ネットワーク接続やファイル読み書きは行いません。DRM など暗号化された配信は対象外です。

## 仕様

- 行区切りは CRLF・LF・CR のいずれかです。先頭の BOM は取り除きます。
- 先頭行が `#EXTM3U` でなければ `NOT_HLS` で拒否します。
- `EXT-X-KEY` と `EXT-X-SESSION-KEY` の `METHOD` が `NONE` 以外（`AES-128`・`SAMPLE-AES` など）の時は `PROTECTED` で拒否します。`METHOD` が無い鍵も安全側に倒して拒否します。
- マスタープレイリスト（`EXT-X-STREAM-INF` を含む）は `variants` を返します。各要素は `{ uri, bandwidth, resolution, codecs }` です。`resolution` と `codecs` は無ければ `null` です。
- メディアプレイリストは `segments`（`{ uri, duration_s }` の配列）、`target_duration`、`endlist`（boolean）を返します。
- URI の相対パスは解決せず、書かれたままの値を返します。
- 行数が 20000 を超える入力は `TOO_MANY_LINES` で拒否します。
- 文字列以外の入力は `INVALID_INPUT` で拒否します。

## 使い方

- `parseHlsPlaylist(text)`：成功時は `{ ok: true, playlist }`、失敗時は `{ ok: false, reason }` を返します。
- `playlist` は、マスターなら `{ variants }`、メディアなら `{ segments, target_duration, endlist }` です。

## 入出力（operation `parse_hls`）

- 入力：`text`（文字列）。
- 出力：失敗時は `{ ok: false, reason }`。成功時は `variants`、または `segments`・`target_duration`・`endlist` を直接返します。
- 失敗の `reason` は `INVALID_INPUT`・`TOO_MANY_LINES`・`NOT_HLS`・`PROTECTED` のいずれかです。

## 制限

- 変数置換（`EXT-X-DEFINE`）、バイトレンジ、`EXT-X-MAP` などは解析の対象外です。
- セグメントの取得や鍵の取得は行いません。

## テスト

`node --test components/hls-playlist-parser/test/*.test.mjs`
