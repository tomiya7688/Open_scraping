# 動画形式の登録と判定（開発版 v0.1）

動画候補の `url`・`mime`・`extension`・`codecs` を見て、対応形式（MP4・WebM・MOV・MKV と HLS・DASH の manifest）・データ種別・対応可否を判定する内製部品です（Issue #38）。

## 要約

- 対応形式の表は `MEDIA_FORMATS` の定数です。判定は純粋関数の `classifyMedia` が行います。
- Node 標準ライブラリのみを使い、ネットワーク・ファイル書込みはありません。
- DRM（Widevine・PlayReady など）の指定は対象外（`drm-out-of-scope`、#65 の方針）です。

## 仕様

- 入力：`classifyMedia(candidate)` の `candidate` は `{ url, mime, extension, codecs? }` です。`key_system` も任意で受け付けます。
- 形式は `url` の拡張子、`extension`、`mime` の順に対応表で決めます。異なる形式が 2 つ以上あれば食い違いです。
- 出力は `{ format, supported, data_kind, reason, mismatch }` です。
  - `format`：`mp4` / `webm` / `mov` / `mkv` / `hls` / `dash` / `unknown`。
  - `data_kind`：`video-file`、HLS・DASH は `media-stream-manifest`。`unknown` の時は `null`。
  - `reason`：`supported` / `drm-out-of-scope` / `mismatch` / `unsupported-format` / `unsupported-codec`。
  - `mismatch`：拡張子と mime などの形式が食い違えば `true`（その時 `format` は `unknown`、`supported` は `false`）。
- 判定順は DRM、食い違い、形式不明、コーデック、対応可の順です。
- `codecs` は文字列（カンマ区切り）か配列で、`avc1.*`・`mp4a.*`・`vp09.*` などは族名で正規化します。形式ごとの対応コーデックに無いものがあれば `unsupported-codec` です。

## Operation

- `classify_media`：入力 `candidate`（型 `open-scraping.media-candidate/v1`）、出力 `classification`（型 `open-scraping.media-classification/v1`）。

## 既知の制限

- 対応コーデックは表の値（MP4/MOV は H.264・AAC、WebM は VP9・Opus など）だけです。HEVC・AV1 は対応外です。
- 動画データの取得・デコード、マニフェスト本文の解析は行いません。
- Host への登録（`components/_shared/test/host-invoke.test.mjs` の追記など）は本部品の作業範囲外です。
