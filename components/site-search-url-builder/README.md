# サイト内検索URLビルダー（開発版 v0.1）

サイト内検索の設定（基準URL、検索語のパラメータ名、追加パラメータ、ページ番号）から検索URLを組み立てる純粋関数の部品です。Issue #18 の一部です。

## 仕様

- 関数は `buildSiteSearchUrl(input)` です。例外は投げず、不正な入力も戻り値で返します。
- 入力は `{ baseUrl, queryParam, query, extraParams?, page?, pageParam? }` です。
  - `baseUrl` は http または https のみ使えます。認証情報（`user:pass@`）を含むと拒否します。
  - `queryParam` と `pageParam`（既定 `page`）は英数字と `_` `-` のみ使えます。
  - `query` は前後の空白を除いて判定し、空なら拒否します。
  - `extraParams` は値が文字列のオブジェクトです。名前が `queryParam` または `pageParam` と同じなら拒否します。
  - `page` は 1 以上の整数です。2 以上の時だけ `pageParam` を付けます。
- 組み立ては `URL` と `URLSearchParams` を使い、値はすべてエンコードします。
- `baseUrl` の既存クエリは残し、`queryParam`、`extraParams`、`pageParam` の順に追加します。
- 外部ライブラリは使わず、Node 標準のみを使います。

## 出力

成功時は `{ ok: true, url }` です。失敗時は `{ ok: false, reason }` で、`reason` は次のいずれかです。

| reason | 意味 |
| --- | --- |
| `invalid_input` | 形式が不正（解析できない baseUrl、認証情報を含む、パラメータ名や page が不正など） |
| `unsafe_scheme` | scheme が http/https 以外（javascript:、file:、data: など） |
| `empty_query` | 検索語が空（前後の空白を除いて判定） |
| `reserved_param` | extraParams の名前が queryParam または pageParam と同じ |

## 例

```js
buildSiteSearchUrl({ baseUrl: "https://example.com/search", queryParam: "q", query: "猫", page: 2 });
// { ok: true, url: "https://example.com/search?q=%E7%8C%AB&page=2" }
```

## 注意

Host統合や worker は本部品に含みません。`manifest.json` や `index.ts` は後続作業で扱います。

## テスト

`node --test components/site-search-url-builder/test/*.test.mjs`
