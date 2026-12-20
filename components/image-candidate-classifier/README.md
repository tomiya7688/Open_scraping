# 画像候補の区別（開発版 v0.1）

画像候補の `url`・`width`・`height`・`mime`・`source_kind`・`is_derivative` を見て、各候補に `role` を付ける部品です（Issue #29 の内製部品）。元画像・派生プレビュー・アイコン・寸法不明の区別だけを扱います。画像の除外や重複判定は `image-filter` の役割です。

## 要約

- 入力は候補の配列で、出力は入力順の `classified` 配列です。
- 画像データの取得・デコードは行いません。ネットワークとファイル書込みもありません（Node 標準ライブラリのみ）。

## 仕様

- 入力：`classifyImages(candidates)` の `candidates` は `{ url, width, height, mime, source_kind, is_derivative }` の配列です。
- `role` の判定順は次のとおりです。
  1. `unknown`：`width` または `height` が正の整数でない（寸法不明）。
  2. `icon`：いずれかの辺が 32px 以下（`min(width, height) <= 32`）。
  3. `preview`：`is_derivative` が `true`（厳密な真）、または最長辺が 400px 未満（仮の既定値）。
  4. `original`：上記以外。
- 寸法不明の候補も除外せず `unknown` で返します。
- `warnings` は文字列の配列です。`url` の拡張子が対応表にあり、`mime` が文字列で与えられ、正規の MIME と異なる時に `mime_extension_mismatch` を入れます。MIME のパラメータ（`; charset=...`）は除き、大文字小文字は区別しません。拡張子が無い・表に無い・MIME が無い場合は警告しません。
- 各要素は元の候補の全フィールドを残し、`role` と `warnings` を加えます。`source_kind` は判定に使いません。
- `candidates` が配列でない、または要素がオブジェクトでない場合は `TypeError` を投げます（呼び出し側の誤用のため）。

## 出力

```json
{ "classified": [{ "url": "https://e.com/a.png", "width": 1200, "height": 900, "mime": "image/jpeg", "source_kind": "img", "is_derivative": false, "role": "original", "warnings": ["mime_extension_mismatch"] }] }
```

## Operation

- `classify_images`：入力 `candidates`（型 `open-scraping.image-candidates/v1`）、出力 `classified`（型 `open-scraping.image-classified-candidates/v1`）。

## 既知の制限

- プレビューの「サイズが小さい」閾値 400px は仕様で定まっていない仮の値です。定数 `PREVIEW_MAX_SIDE` で変えられますが、オプションとしては公開していません。
- アイコンの「一辺が 32px 以下」は、いずれかの辺が 32px 以下と解釈しています。
- `worker.mjs` と `manifest.json` は作りましたが、Host の登録（`components/_shared/test/host-invoke.test.mjs` の SAMPLES 追記など）は本部品の作業範囲外のため未対応です。

## テスト

`node --test components/image-candidate-classifier/test/*.test.mjs`
