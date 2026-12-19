# 品質レポート集計（開発版 v0.1）

端から端の抽出結果について、網羅度・精度の代理指標・来歴整合を集計する純粋関数の部品です。Issue #84 の集計部分にあたります。

## 仕様

- 入力：`buildQualityReport({ items, requiredFields })`
  - `items`：`{ id, fields: {name: value}, provenance: {source, capturedAt} }` の配列
  - `requiredFields`：必須フィールド名の配列
- 網羅度（`coverage`）：必須フィールドが全て有効な項目の割合。
- 精度の代理指標（`validRate`）：`項目数 × 必須フィールド数` に対する有効な値の割合。
- 来歴整合（`provenanceIssues`）：次の場合に `{id, reason}` を追加します。
  - `source_missing`：`source` が未定義または null
  - `source_empty`：`source` が空白のみの文字列
  - `capturedAt_missing`：`capturedAt` が未定義、null、空文字
- `ok`：`provenanceIssues` が空かつ `total > 0` のとき true。

## 判断

- 有効な値は、未定義・null・空白のみの文字列・空配列を除いたものとします。
- 分母が 0 の場合、`coverage` と `validRate` は 0 です。
- 必須フィールドが空の場合、有効な項目は全件とみなして網羅度を求めます（`validRate` は 0）。
- 入力が配列でない場合は空の集計として扱います。
- 通信とファイル書込は行いません。Node 標準のみを使います。

## 出力

```json
{ "total": 2, "coverage": 0.5, "validRate": 0.5, "provenanceIssues": [{ "id": "b", "reason": "source_missing" }], "ok": false }
```

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/quality-report/test/*.test.mjs`
