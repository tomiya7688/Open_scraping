# 取得経路ルーター（開発版 v0.1）

取得経路の選択（capability一致と最安順のfallback）と、失敗理由の統一（code と retryable）を行う部品です。Issue #69 の選択部分にあたります。

## 仕様

### planAcquisition({ routes, required, failed })

- 入力：`routes` は `{ id, capabilities: string[], cost: number }` の配列、`required` は要求 capability の配列、`failed` は既に失敗した経路 id の配列です。
- `required` の全 capability を持ち、`failed` に含まれない経路を候補にします。
- 候補を cost の昇順に並べます。同じ cost は id の辞書順です。
- 候補があれば `{ ok: true, order: [id...] }` を返します。先頭が第一選択で、以降は fallback の順序です。
- 候補が無ければ `{ ok: false, reason: "no_capable_route" }` を返します。
- 不正な経路項目（id が文字列でない、cost が有限数でない、capabilities が配列でない）は候補から除外し、例外にはしません。

### normalizeFailure(raw)

- 入力：HTTP ステータスの数値、エラー文字列、または `status` / `statusCode` / `message` / `code` / `name` を持つオブジェクトです。
- 判定の順序は次のとおりです。
  1. HTTP 403 / 429 は `blocked`
  2. HTTP 404 は `not_found`
  3. タイムアウト表現（`timeout`、`timed out`、`ETIMEDOUT` を含む文字列）は `timeout`
  4. それ以外は `unknown`
- `retryable` は `timeout` と `unknown` で true、`blocked` と `not_found` で false です。

## 出力

```json
{ "ok": true, "order": ["cache", "html", "browser"] }
{ "code": "blocked", "retryable": false }
```

## 注意

- Node 標準のみを使い、通信とファイル書込は行いません。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host 統合は後続作業です。
- 経路の取得処理そのものや、fallback の実行制御は含みません。

## テスト

`node --test components/acquisition-router/test/*.test.mjs`
