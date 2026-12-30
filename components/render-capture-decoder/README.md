# 描画結果の画像データ検査（開発版 v0.1）

描画結果の画像データ（base64）の先頭だけを読み、形式（PNG / JPEG）と寸法を取り出す内製部品です（Issue #60 相当）。描画そのものはブラウザで行うため、本部品には含みません。

## 要約

- 入力は `data_base64` と `mime` です。出力は `format`、`width`、`height`、`mismatch` です。
- ピクセルの復号はしません。PNG は IHDR、JPEG は SOF マーカーだけを読みます。
- ネットワークとファイル書込みはありません（Node 標準ライブラリのみ）。

## 仕様

- `inspectCapture(inputs)`（`render-capture-decoder.mjs`）は純粋関数です。
- 入力：`data_base64`（必須、base64 文字列）、`mime`（任意、宣言された MIME）、`max_base64_length`（任意、正の整数。既定は 50MiB 相当の 52428800 文字）。
- 上限を超えた入力は、復号の前に `capture_too_large` で失敗します。
- PNG は署名・最初のチャンクが長さ 13 の IHDR であること・色種とビット深度の組み合わせを確かめます。
- JPEG は SOI から順にマーカーを辿り、最初の SOF（SOF0〜SOF15 のうち DHT・JPG・DAC を除く）から寸法を読みます。
- `mismatch` は、`mime` が空・無し・`application/octet-stream` の時は `false` です。それ以外は、パラメータを除いて小文字にした MIME を形式と比べ、食い違えば `true` です。
- 寸法が 0 の時や、PNG の値が 2^31-1 を超える時は `invalid_dimensions` で失敗します。

## 出力

```json
{ "format": "png", "width": 640, "height": 480, "mismatch": false }
```

## 失敗コード（reason）

`invalid_input`、`invalid_max_length`、`missing_data_base64`、`empty_data_base64`、`capture_too_large`、`invalid_base64`、`invalid_mime`、`unsupported_format`、`invalid_png_header`、`invalid_jpeg_marker`、`jpeg_sof_not_found`、`invalid_dimensions`。

## Operation

- `inspect_capture`：入力 `data_base64`・`mime`・`max_base64_length`、出力 `format`・`width`・`height`・`mismatch`。

## 既知の制限

- PNG のビット深度と色種は検査のみで、出力には含めません。
- PNG の CRC は検査しません。
- Host への登録（`components/_shared/test/host-invoke.test.mjs` など）は本部品の作業範囲外のため未対応です。

## テスト

`node --test components/render-capture-decoder/test/*.test.mjs`
