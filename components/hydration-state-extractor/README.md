# hydration-state-extractor

取得済み HTML 文字列から、SPA が埋め込んだ状態（hydration state）を JSON として取り出します（Issue #56 相当）。外部ライブラリは使いません。JavaScript は実行しません。

## 使い方

```js
import { extractHydrationStates } from "./hydration-state-extractor.mjs";
const r = extractHydrationStates(html);
// r = { ok:true, states:[{ source_kind, locator, value }], errors:[{ source_kind, locator, reason }] }
```

- `source_kind` は次のいずれかです。
  - `next_data`: `<script id="__NEXT_DATA__" type="application/json">`
  - `window_assignment`: `window.__INITIAL_STATE__ = {...};` または `window.__NUXT__ = ...;`
  - `application_json`: その他の `<script type="application/json">`
- `locator` は script の id、または window の変数名です。id の無い application/json は `script[番号]` とし、番号は文書内の script 要素の 0 始まりの順番です。
- 結果は文書順に並びます。
- 取り出した値は JSON.parse で検証します。壊れていれば `errors` に reason 付きで記録し、全体は失敗にしません。
- window 代入は `__INITIAL_STATE__` と `__NUXT__` だけを対象にします。それ以外の変数は無視します。
- 右辺が `{` か `[` で始まらないもの（関数呼び出しなど）は JSON ではないので、記録せず読み飛ばします。
- html が文字列でなければ `{ ok:false, reason, code:"INVALID_HTML" }` を返します。
- 第 2 引数 `maxBodyBytes` で取り出す本文 1 件のバイト数上限を指定できます（既定 2 MiB）。省略・null・正の整数でない値は既定値として扱います。取り出し対象（`application/json` の script と window 代入を含む script）の本文が上限を超えると `{ ok:false, reason, code:"BODY_TOO_LARGE" }` を返します。無関係な script は判定の対象外です。

## operation

- 名前: `extract_hydration_states`
- 入力: `html`（HTML 文字列）
- 出力: `states`（配列）と `errors`（配列）。失敗は `INVALID_HTML` か `BODY_TOO_LARGE` です。

## 限界

- 正規表現による抽出で、完全な HTML パーサーではありません。コメント内や文字列内の script を誤検出することがあります。
- window 代入の終端は字句的な括弧の対応で求めます。JavaScript のコメントや正規表現リテラルに含まれる括弧は数えません。その場合は JSON.parse の失敗として `errors` に入ります。
- JavaScript の式（単一引用符の文字列、末尾カンマなど）は JSON ではないため、解析できずに `errors` に入ります。
- 本文の上限は取り出し対象の script 1 件ごとの判定です。全体の HTML サイズは制限しません。
- `@context` の解決や正規化は行いません。

## テスト

`node --test components/hydration-state-extractor/test/*.test.mjs`
