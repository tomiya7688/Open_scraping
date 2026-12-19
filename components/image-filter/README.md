# 画像の条件一致・類似度フィルター（開発版 v0.1）

画像のメタデータ（幅・高さ・形式・バイト数・pHash）で、最小サイズ、許可形式、最大バイト数、近似重複を判定する部品です（Issue #36 の判定部分）。画像のデコードは行いません。

## 仕様

- 入力：`filterImages(items, options)` の `items` は `{ id, width, height, format, bytes, perceptualHash? }` の配列です。
- `width` と `height` は正の整数、`format` は空でない文字列、`bytes` は 0 以上の数です。`perceptualHash` は任意で、指定する場合は空でない16進文字列です。
- `options`（省略可）：`minWidth`（既定 0）、`minHeight`（既定 0）、`allowedFormats`（既定 `null` で全形式を許可。大文字小文字は区別しません）、`maxBytes`（既定 `Infinity`）、`maxHammingDistance`（既定 5）。
- 判定順は次のとおりです。`invalid_metadata`（メタデータ不正）、`too_small`（最小幅・高さ未満）、`format_not_allowed`（許可外形式）、`too_large`（最大バイト数超過）、`near_duplicate`（近似重複）。
- 近似重複：判定を通過し残した項目のうち、両方に `perceptualHash` があり、ハミング距離が `maxHammingDistance` 以下のものがあれば除外します。先に残った項目が代表です。桁数が異なる pHash は比較せず、重複とはしません。
- 不正な `options` と `items` 以外の配列でない入力は `TypeError` を投げます（呼び出し側の誤用のため）。項目単位の不正は例外にせず `invalid_metadata` とします。
- 外部ライブラリは使わず、画像のデコード・通信・ファイル書込もありません。

## 出力

```json
{ "kept": [{ "id": "a", "width": 800, "height": 600, "format": "jpeg", "bytes": 1000 }], "rejected": [{ "item": { "id": "b" }, "reason": "invalid_metadata" }] }
```

`kept` と `rejected` の合計は入力件数と一致します。両方とも入力順を保ちます。

## 誤除外の測定

`measureFalseRejects(results, expectedKeepIds)` は、残すべき id（期待 id）のうち `kept` に含まれないものを誤除外として数えます。戻り値は `{ falseRejectRate, falseRejects }` です。`falseRejectRate` は誤除外件数を期待件数で割った値で、期待件数が 0 のときは 0 です。期待 id の重複は除いて数えます。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/image-filter/test/*.test.mjs`
