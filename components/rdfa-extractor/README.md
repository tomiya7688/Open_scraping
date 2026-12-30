# RDFa 抽出（開発版 v0.1）

HTML 文字列から RDFa（`typeof`・`property`・`vocab`・`content`）の item を取り出す純粋な部品です。Issue #47 の RDFa 部分に当たります。外部ネットワーク・DOM ライブラリは使わず、標準ライブラリだけで動きます。

## 仕様

- `typeof` が空でない要素ごとに 1 つの item を作り、文書順に並べます。
- `type` は `typeof` の値です（複数あれば空白区切りのまま）。
- `vocab` は、その要素か祖先で最も近い `vocab` 属性の値です。空の `vocab` は `null` に戻します。無ければ `null` です。
- `properties` は `property` の名前ごとの値の配列です。空白区切りの複数名は、それぞれに同じ値を入れます。
- 値は次の順で決めます。`content` 属性（前後の空白を除く）、`a` と `link` の `href`、`img` の `src`、それ以外はテキストです。テキストは空白を 1 個に整理します。
- `typeof` の外にある `property` は item に入りません。
- 入れ子の `typeof` は別 item として扱い、親の `properties` に子孫の値を入れません。
- `source_path` は `/div[1]/span[2]` のような、要素の位置を示す文字列です。
- `script` と `style` の中身は読みません。文字参照は主要なものだけ戻します。

## 使い方

```js
import { extractRdfa } from "./rdfa-extractor.mjs";
const r = extractRdfa(html, { maxItems: 1000 });
// 成功: { ok: true, items: [{ type, vocab, properties, source_path }], truncated: false }
// 失敗: { ok: false, reason: "INVALID_INPUT" | "TOO_LARGE" | "INTERNAL_ERROR" }
```

`options` は省略、または `null` で既定値を使います。`maxItems` が 1 以上 1000 以下の整数でない時も既定値（1000）を使います。例外は投げず、想定外の失敗は `INTERNAL_ERROR` で返します。

## 入出力（operation `extract_rdfa`）

- 入力：`html`（HTML 文字列）。文字列でない時は `INVALID_INPUT` で失敗します。UTF-8 で 256 KiB を超える時は `TOO_LARGE` で失敗します。
- 出力：`items`（item の配列）と `truncated`（件数が上限 1000 を超えて打ち切った時だけ `true`）。

## 限界

- 簡易的な走査で、HTML の完全な仕様には従いません。深さ 256 を超える要素は親に平坦化され、その値は空文字になります。
- RDFa の CURIE・IRI の展開は行いません。`property` と `typeof` は書かれた値のまま返します。
- `resource`・`rel`・`rev`・`about` など、本部品で扱わない属性は読みません。

## テスト

`node --test components/rdfa-extractor/test/*.test.mjs`
