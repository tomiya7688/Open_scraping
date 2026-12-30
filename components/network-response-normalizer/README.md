# network-response-normalizer

取得済みのネットワーク応答の記録から、JSON と GraphQL の応答を取り出す純粋関数です（Issue #55 相当）。Node 標準ライブラリだけを使い、ネットワークやファイルには触れません。ブラウザは使いません。

## 使い方

```js
import { normalize_responses } from "./network-response-normalizer.mjs";
const r = normalize_responses(records);
// r = { ok:true, responses:[{ kind, url, status, value }], excluded:[{ url, method, status, reason }] }
```

- 入力 `records` は配列です。各要素は `{ url, method, status, content_type, body_base64 }` です。
- `body_base64` は Node の Buffer で復号します。
- `kind` は次のいずれかです。
  - `json`: Content-Type が `application/json`、または `+json` で終わるもの。`value` は JSON.parse した値です。
  - `graphql`: method が POST で、JSON の本文に `query` 文字列があるもの。`value` は `{ operationName, variables }` です。無ければ null です。
- JSON でも GraphQL でもない応答は `responses` にも `excluded` にも入れません。
- `excluded` の `reason` は次のいずれかです。
  - `NON_2XX_STATUS`: status が 2xx 以外。
  - `BODY_TOO_LARGE`: 復号後の本文が 1MiB を超える。
  - `INVALID_JSON`: JSON の本文が解析できない。
  - `INVALID_RECORD`: 記録がオブジェクトでない、または `body_base64` が文字列でない。
- `records` が配列でなければ `{ ok:false, reason:"INVALID_RECORDS" }` を返します。

## operation

- 名前: `normalize_responses`
- 入力: `records`（`open-scraping.network-response-records/v1`）
- 出力: `responses`（`open-scraping.normalized-network-responses/v1`）と `excluded`（`open-scraping.network-response-exclusions/v1`、任意）。

## 限界

- GraphQL のバッチ形式（配列の要求）は対象外です。
- GraphQL の判定には POST と JSON の Content-Type の両方を必要とします。
- 応答の本文の内容（GraphQL の data など）は解釈しません。

## テスト

`node --test components/network-response-normalizer/test/*.test.mjs`
