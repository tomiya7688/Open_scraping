# 抽出精度の評価指標部品（開発版 v0.1）

Web抽出結果を正解データと比べ、フィールド単位の precision・recall・F1 を算出する部品です。Issue #54（benchmark suite）の評価指標部分にあたります。

## 仕様

- 入口は `scoreFields(cases)`（`extraction-metrics.mjs`）です。
- 入力：`[{ id, expected: {field: value}, actual: {field: value} }]` の配列です。
- 値の比較は、`null`/`undefined` を空文字とみなし、`trim` と連続空白の1文字化を行ってから完全一致で判定します。
- フィールドごとに次のように数えます。
  - TP：正解があり、抽出値と一致した。
  - FN：正解があるのに、一致しない、または抽出されていない。
  - FP：抽出値があるのに、一致しない、または正解が無い。
- F1 は `2TP / (2TP + FP + FN)` で計算します。
- マクロ平均は、フィールドごとの指標の単純平均です。マイクロ平均は、全フィールドの TP/FP/FN を合算して計算します。
- 分母が0の指標は `0` とし、`reason` に理由を入れます。
- 外部ライブラリは使わず、Node標準のみで動きます。通信とファイル書込はありません。

## 出力

```json
{
  "case_count": 1,
  "fields": { "title": { "tp": 1, "fp": 0, "fn": 0, "precision": { "value": 1, "reason": null }, "recall": { "value": 1, "reason": null }, "f1": { "value": 1, "reason": null } } },
  "macro": { "precision": { "value": 1, "reason": null }, "recall": { "value": 1, "reason": null }, "f1": { "value": 1, "reason": null } },
  "micro": { "tp": 1, "fp": 0, "fn": 0, "precision": { "value": 1, "reason": null }, "recall": { "value": 1, "reason": null }, "f1": { "value": 1, "reason": null } }
}
```

## 注意

- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。
- SWDE・PLAtE・CleanEval などのデータセット読込は本部品の範囲外です。

## テスト

`node --test components/extraction-metrics/test/*.test.mjs`
