# 内製の品質フィルター（開発版 v0.1）

取得済み項目を文字数・読取可否・バイト数の範囲で keep / reject に判定する部品です（Issue #34）。外部ライブラリは使わず、判定は同期的に行います。

## 仕様

- 入力：`judgeQuality({ items, rules })`
  - `items`：`{ id, text?, bytes? }` の配列。`id` は文字列または数値。
  - `rules`：`{ minLength?, maxLength?, minReadableRatio?, minBytes?, maxBytes? }`。省略可。省略時は全項目を keep します。
- `text` の項目は文字数（コードポイント数）と読取可否を評価します。
  - 文字数は `Array.from(text).length` で数えます。サロゲートペアの絵文字は 1 文字です。
  - 読めない文字は、制御文字（`\t` `\n` `\r` を除く）と U+FFFD（置換文字）です。読取可能率は「読めない文字を除いた文字数 ÷ 全文字数」で、`minReadableRatio` 未満なら `unreadable` で reject します。
  - 空文字の読取可能率は 1 とみなします。
- `bytes` の項目はバイト数の範囲のみ評価します。`text` と `bytes` の両方があるときは両方を評価します。
- 範囲は下限・上限とも境界を含みます。
- 判定は入力順に行い、keep と reject はそれぞれ入力順に並びます。元の項目は変更しません。

## 理由コード

| 理由 | 意味 |
| --- | --- |
| `too_short` | 文字数が `minLength` 未満 |
| `too_long` | 文字数が `maxLength` を超える |
| `unreadable` | 読取可能率が `minReadableRatio` 未満 |
| `too_small_bytes` | バイト数が `minBytes` 未満 |
| `too_large_bytes` | バイト数が `maxBytes` を超える |
| `invalid_item` | 項目が不正（オブジェクトでない、`id` が無い、`text` と `bytes` がどちらも無い、型が不正） |

## 出力

```json
{ "ok": true, "kept": ["a"], "rejected": [{ "id": "b", "reason": "too_short" }] }
```

- 入力全体が不正な場合は `{ "ok": false, "reason": "..." }` を返します。
  - `items_not_array`：`items` が配列でない。
  - `rules_not_object`：`rules` が省略・`undefined` 以外でオブジェクトでない（配列や `null` を含む）。
  - `invalid_rule:<キー名>`：値が不正（負の数、整数でない文字列、`minReadableRatio` が 0〜1 の範囲外、`NaN` や `Infinity` など）。
  - `invalid_rule:length_range` / `invalid_rule:bytes_range`：下限が上限を超える。
- 項目単位の不正は例外にせず、`rejected` に `invalid_item` として入ります。その場合 `id` が取れなければ `null` です。

## 注意

- 未知の規則キーは無視します。
- `bytes` は数値（0 以上の有限値）のみ受け付けます。`Buffer` や `Uint8Array` のバイト列からの長さ計算は呼び出し側で行います。
- 取得していない内容を評価済みとしないため、この部品は `text` や `bytes` が実際に渡された項目だけを評価します。

## テスト

`node --test components/quality-filter/test/quality-filter.test.mjs`
