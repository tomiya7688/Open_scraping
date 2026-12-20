# ベンチマーク単位の集計部品（開発版 v0.1）

複数ページ（ケース）の評価結果を、ベンチマーク全体の件数・マクロ平均・マイクロ平均・最小最大にまとめる部品です。Issue #54（benchmark suite）の集計部分にあたります。

フィールド単位の precision・recall・F1 の算出は `components/extraction-metrics/` が担当します。本部品はその結果（ケース単位の指標）を受けて集計するだけです。

## 仕様

- 入口は `aggregateBenchmark(cases)`（`extraction-benchmark-metrics.mjs`）です。
- 入力は `[{ case_id, precision, recall, f1, tokens? }]` の配列です。
  - `precision`・`recall`・`f1` は 0〜1 の有限な数値です。
  - `tokens` は任意です。指定する場合は 0 以上の有限な数値です。
- 次のケースは集計せず、`excluded` に `{ case_id, reason }` を記録します。全体は失敗にしません。
  - 指標が欠損している（`missing`）、数値でない（`not_number`）、0〜1 の範囲外（`out_of_range`）。
  - `tokens` が数値でない、または負（`tokens:not_number` / `tokens:negative`）。
  - `case_id` が無い（`case_id:missing`）、オブジェクトでない（`not_object`）。`case_id` の代わりに `index:N` を入れます。
- 使えるケースが 0 件なら、`{ ok: false, reason }` を返します。`reason` は次のとおりです。
  - `NO_CASES`：配列が空です。
  - `ALL_CASES_EXCLUDED`：全件が除外されました。
  - `INVALID_INPUT`：配列ではありません。

## 集計方法

- `case_count`：入力のケース数です。
- `evaluated_count`：集計に使ったケース数です。
- `failed_count`：除外したケース数（評価に使えなかった件数）です。
- `macro`：指標ごとの単純平均です。
- `micro`：次のどちらかで求めます。
  - 全ケースに `tokens` があり、その合計が 0 より大きい場合は、tokens で重み付けした平均です。
  - それ以外（`tokens` が一部でも無い、または合計が 0）は件数ベースの単純平均で代用します。
- `range`：指標ごとの最小・最大です。
- `method`：`micro` の算出方法を書いた文字列です。代用した場合はその旨が入ります。
- 値は丸めません。

## 出力例

```json
{
  "case_count": 2,
  "evaluated_count": 1,
  "failed_count": 1,
  "excluded": [{ "case_id": "b", "reason": "precision:out_of_range" }],
  "macro": { "precision": 1, "recall": 1, "f1": 1 },
  "micro": { "precision": 1, "recall": 1, "f1": 1 },
  "range": { "precision": { "min": 1, "max": 1 }, "recall": { "min": 1, "max": 1 }, "f1": { "min": 1, "max": 1 } },
  "method": "micro: tokens が未指定のケースがあるため件数ベースの単純平均で代用"
}
```

## RPC

- `manifest.json` の operation は `aggregate_benchmark` です。
  - 入力 `cases` は `open-scraping.benchmark-case-scores/v1` です。
  - 出力 `summary` は `open-scraping.benchmark-summary/v1` です。
- `worker.mjs` は標準入出力の JSON-RPC で動きます。成功時は `summary` を返し、失敗時は `reason` を error のコードにします。

## 注意

- 入力の `case_id` の重複は検査しません。重複するとそのケースは二重に数えられます。
- 外部ライブラリは使わず、Node標準のみで動きます。通信とファイル書込はありません。
- SWDE・PLAtE・CleanEval などのデータセット読込は本部品の範囲外です。

## テスト

`node --test components/extraction-benchmark-metrics/test/*.test.mjs`
