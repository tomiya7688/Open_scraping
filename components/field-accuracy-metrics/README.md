# 品質レポートの指標部品（開発版 v0.1）

正解項目と出力レコードから、品質レポートの指標（網羅度・過剰率・精度・再現率・F1・来歴整合率）を計算する部品です。設計は [品質レポートの設計](../../docs/quality-report-design.md) の第3.5節と第3.6節に従います。

## 仕様

- 入口は `computeFieldAccuracyMetrics(inputs)`（`field-accuracy-metrics.mjs`）です。
- 入力は次のとおりです。
  - `gold`：正解項目の配列。`{ id, fields }`。
  - `output`：出力レコードの配列。`{ id, fields }`。
  - `key`（省略可、既定 `name`）：対応付けキーのフィールド名。
  - `provenance_issues`（省略可、既定 `[]`）：`{ record_id, code }` の配列。quality-report と provenance-consistency-checker の問題の和集合を渡します。
- 一致は、対応付けキーの値（trim と連続空白の1文字化の後）が、正解と出力でそれぞれ1件ずつ、同じ値の項目がある組です。重複した値は一致させません。
- 指標は次のとおりです。
  - 網羅度 `coverage`：一致した正解数 M ÷ 正解数 G。
  - 過剰率 `extra_rate`：(O − M) ÷ O。
  - 精度 `precision`：一致した組だけで、フィールド単位の TP ÷ (TP + FP)。
  - 再現率 `recall`：全正解で、TP ÷ (TP + FN)。一致しなかった正解は抽出値を空として FN に数えます。
  - F1 `f1`：精度と再現率の調和平均 2PR ÷ (P + R)。
  - 来歴整合率 `provenance.ok_rate`：問題の無い出力レコード数 ÷ O。
- 分母が0の指標は `value` を `null` にし、`reason` に理由を入れます（`empty_gold`・`no_output`・`no_records` など）。
- 不正な入力は `{ ok: false, reason: "invalid_input" }` を返します。例外は投げません。
- 外部通信とファイル書込はありません。

## 出力

```json
{
  "coverage": { "value": 0.5, "matched": 1, "gold": 2, "reason": null },
  "extra_rate": { "value": 0.5, "extra": 1, "output": 2, "reason": null },
  "field_metrics": {
    "precision": { "value": 1, "reason": null },
    "recall": { "value": 0.5, "reason": null },
    "f1": { "value": 0.6667, "reason": null }
  },
  "provenance": {
    "ok_rate": { "value": 0.5, "reason": null },
    "records": 2,
    "ok_records": 1,
    "issue_counts": { "source_missing": 1 }
  }
}
```

（上の例の数値は説明用に丸めています。実際の出力は丸めません。）

## 注意

- F1 は、設計の「精度と再現率の調和平均」に従い、精度と再現率の値から計算します。
- 数値の表記ゆれ（全角・半角、カンマ、単位）は正規化しません。
- 来歴整合は記録どうしの一致だけを測ります。出典の本文に値が含まれるかは測りません。

## テスト

`node --test components/field-accuracy-metrics/test/*.test.mjs`
