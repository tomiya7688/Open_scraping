# Microdata 抽出（開発版 v0.1）

HTML 文字列から Microdata（`itemscope`・`itemtype`・`itemprop`・`itemref`）を取り出す純粋な部品です。Issue #47 の Microdata 部分に当たります。外部パーサーと I/O は使いません。

## 仕様

- `itemscope` を持つ要素ごとに 1 つの item を作り、文書順に並べます。
- `type` は `itemtype` の値です（複数あれば空白区切りのまま）。無ければ `null` です。
- `properties` は `itemprop` の名前ごとの値の配列です。空白区切りの複数名は、それぞれに同じ値を入れます。
- 値は要素の種類で決まります。`meta` は `content`、`a` と `link` は `href`、`img` は `src`、`time` は `datetime` です。それ以外はテキストで、空白を 1 個に整理します。
- 入れ子の `itemscope` は別の item として扱い、親の `properties` に入れません。
- `itemref` の参照先（id）の `itemprop` も item に含めます。存在しない id は無視します。
- `source_path` は `/div[2]/span[1]` のような、要素の位置を示す文字列です。
- `script` と `style` の中身は読みません。文字参照は主要なものだけ戻します。

## 使い方

```js
import { extractMicrodata } from "./microdata-extractor.mjs";
const r = extractMicrodata(html);
// 成功: { ok: true, items: [{ type, properties, source_path }], truncated: false }
// 失敗: { ok: false, reason: "INVALID_INPUT" | "TOO_LARGE" }
```

## 入出力（operation `extract_microdata`）

- 入力：`html`（HTML 文字列）。文字列でない時は `INVALID_INPUT` で失敗します。UTF-8 で 256 KiB を超える時は `TOO_LARGE` で失敗します。
- 出力：`items`（item の配列）と `truncated`（件数が上限 1000 を超えて打ち切った時だけ `true`）。

## 限界

- 簡易的な走査で、HTML の完全な仕様には従いません。不正な HTML は閉じ忘れを末尾で閉じる程度の扱いです。
- `itemprop` が `itemscope` の要素だった場合、その入れ子の item は作られますが、親の値としては入りません。
- `meta`・`a`・`link`・`img`・`time` 以外の属性値（`data` や `src` など）は読みません。

## テスト

`node --test components/microdata-extractor/test/*.test.mjs`
