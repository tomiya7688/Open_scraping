# AI来歴の保留・除外ポリシー（開発版 v0.1）

既存の `ai-text-origin-filter` の判定結果を入力に、利用者が選んだモードで項目を「除外」「保留」「保持」に振り分ける部品です。判定そのものは行いません。

## 仕様

- 入口は `applyAiOriginPolicy({ items, mode })` の純粋関数です。通信とファイル書込は行いません。
- `mode` は `exclude`（除外）、`hold`（保留）、`keep`（全て残す）のいずれかです。それ以外は `{ ok: false, reason: "unknown_mode" }` を返します。
- `items` の各項目は任意で `assessment`（`assessTextOrigin` の戻り値の `origin` と `decision` と `reasons`）を持ちます。`assessment` が無い項目は「検知なし」として残します。
- `assessment.decision` が `keep` 以外の項目を、`exclude` では `excluded` へ、`hold` では `review` へ入れます。`keep` モードでは全件を `kept` に残します。
- 各項目には `provenance: { origin, policy }` を付けます。入力項目は変更しません。

## provenance.origin の対応

| 既存フィルターの origin | provenance.origin |
| --- | --- |
| `user_labeled_ai`, `source_claimed_ai`, `suspected_ai` | `ai_suspected` |
| `user_labeled_human` | `human_or_unchecked` |
| `unknown`, `conflicted`, `mixed`、判定なし | `unknown` |

## 出力

```json
{ "ok": true, "mode": "hold", "kept": [], "excluded": [], "review": [] }
```

失敗時は `{ "ok": false, "reason": "unknown_mode" | "invalid_items" }` です。`kept`、`excluded`、`review` の合計は入力件数と一致します。

## 注意

- 判定の根拠は既存フィルターの出力に依存します。サイトの申告や利用者のラベルは検証済みの証明ではありません。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/ai-origin-policy/test/*.test.mjs`
