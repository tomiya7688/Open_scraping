# jsonld-extractor

HTML文字列から `<script type="application/ld+json">` を抽出し、JSON-LDを解析します（Issue #47）。外部ライブラリは使いません。

## 使い方

```js
import { extractJsonLd } from "./jsonld-extractor.mjs";
const r = extractJsonLd(html, { maxBlockBytes: 1048576 });
// r = { ok:true, items:[{ index, type, data }], errors:[{ index, reason }] }
```

- `type` は `@type`（配列ならすべて、無ければ null）です。
- `@graph` があれば内部の要素を展開して items に入れます。入力順を保ちます。
- 解析失敗やサイズ超過のブロックは例外にせず `errors` に記録します。
- html が文字列でなければ `{ ok:false, reason }` を返します。

## 限界

- 正規表現による抽出で、完全なHTMLパーサーではありません（コメント内や文字列内の script を誤検出しうる）。
- Microdata・RDFa は対象外です。
- `@context` の解決や JSON-LD の正規化・展開は行いません。

## テスト

`node --test components/jsonld-extractor/test/jsonld-extractor.test.mjs`
