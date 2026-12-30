# search-result-parser

検索結果ページの HTML から、エンジン別の結果（順位・タイトル・URL・抜粋）を取り出す内製部品です。ネットワークには接続せず、取得済みの HTML だけを扱います。外部ライブラリ（HTML 解析器を含む）は使いません。

## 使い方

```js
import { parseSearchResults } from "./search-result-parser.mjs";
const r = parseSearchResults("duckduckgo", html);
// 成功: { ok:true, results:[{ rank, title, url, snippet }], warnings:[string] }
// 失敗: { ok:false, reason:"UNKNOWN_ENGINE" | "INVALID_HTML" }
```

- 対応エンジンは `duckduckgo`、`bing`、`google`、`yahoo` の 4 種です。
- `rank` は除外後の結果に 1 から振る連番です。
- 結果が 0 件なら成功で空配列を返し、`warnings` にエンジンの HTML 仕様変更の可能性を書きます。

## 正規化と除外

- 相対 URL は各エンジンの基準 URL で絶対化します。
- 転送 URL は宛先を取り出します: DuckDuckGo の `/l/?uddg=`、Bing の `/ck/a?u=`（`a1` 形式の base64url を含む）、Google の `/url?q=`、Yahoo の `/RU=`。宛先が無いものは除外します。
- http / https 以外（`javascript:`、`ftp:` など）は除外します。
- 検索エンジン自身のホストへのリンク（関連検索などの内部リンク）は除外します。
- DuckDuckGo の広告ブロック（`result--ad`）は結果ブロックとして扱いません。

## Operation

- `parse_results`（入力: `engine`, `html`、出力: `result = { results, warnings }`）
- manifest の契約 ID は `open-scraping.search-result-parser/v1` です。

## 限界

- 正規表現と字句的な走査による抽出です。完全な HTML パーサーではないため、属性値に `>` を含む場合や、同じタグが入れ子になった場合は取りこぼす・誤るおそれがあります。
- 各エンジンの HTML 構造は合成 fixture に基づく最小限の想定です。実サイトの構造変更には追随しません（0 件時は warnings で通知します）。
- 結果ブロックの範囲は「次の結果ブロックの開始位置まで」で決めます。
- 巨大な入力に対して正規表現の走査コストが大きくなる可能性があります。

## テスト

`node --test components/search-result-parser/test/*.test.mjs`

fixture は `test/fixtures/` の合成 HTML です。実際のサイトの HTML は使いません。
