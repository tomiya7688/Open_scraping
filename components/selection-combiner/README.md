# 選別結果の組み合わせ部品（selection-combiner）

状態：実装済み（純粋関数のみ）。Issue #33 の一部。

## 要約

複数の任意フィルターが返した判定（`keep` / `reject` / `review`）を、`all` または `any` のルールで1つの採否にまとめる。入力は変更せず、全 id を `kept` / `rejected` / `review` のいずれか1つに振り分ける。閾値の変更による再選別は、保存済みの判定を入力として再実行すればよく、再取得は不要（docs/data.md「選別・再選別」）。

## 使い方

```js
import { combineVerdicts } from "./selection-combiner.mjs";

const result = combineVerdicts({
  mode: "all",
  items: [{ id: "a", verdicts: { 画質: "keep", 重複: "review" } }],
});
// result.ok === true, result.review は ["a"]
```

## 判定ルール

| mode | 判定 |
| --- | --- |
| `all` | reject が1つでもあれば reject。なければ review が1つでもあれば review。全て keep なら keep |
| `any` | keep が1つでもあれば keep。なければ review が1つでもあれば review。全て reject なら reject |

## 戻り値

- 成功: `{ ok: true, kept, rejected, review, reasons }`。`reasons[id]` は `{ mode, decision, verdicts }`。
- 不正入力: `{ ok: false, reason }`。例外は投げない。

`reason` の値: `invalid_mode`、`items_not_array`、`item_not_object`、`invalid_id`、`missing_verdicts`、`empty_verdicts`、`unknown_verdict`、`duplicate_id`。

## 判断点

- `verdicts` が空オブジェクトの項目は、組み合わせ対象がないため不正扱いにした。
- id の重複は、全 id が1回だけ出る条件を守れないため不正扱いにした。
- 成功時の戻り値に `ok: true` を加えた（失敗と判別しやすくするため）。

## テスト

```
node --test components/selection-combiner/test/selection-combiner.test.mjs
```
