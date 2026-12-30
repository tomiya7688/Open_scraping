# webtable-classifier

## 要約

HTML の表が「データ表」か「レイアウト用の表」かを判定する純粋関数の部品です。Issue #50 の一部です。外部ライブラリは使わず、Node 標準のみで動きます。

## 入力

```
{
  rows: string[][],          // セルの文字列の二次元配列
  hasTh?: boolean,           // <th> を含むか
  hasCaption?: boolean,      // キャプションがあるか
  nestedTableCount?: number  // 入れ子の表の数
}
```

## 出力

- 成功: `{ ok: true, kind: "data" | "layout" | "unknown", confidence: 0〜1, reasons: string[] }`
- 入力が不正（`rows` が配列でない、行の要素が配列でない）: `{ ok: false, reason: "invalid_input" }`。例外は投げません。

## 判定の材料

- 最低 2 行 × 2 列。これ未満は `layout`（理由 `below_min_size`）。
- 列ごとの型（数値・日付・文字）の一貫性。最も多い型が 70% 以上の列を一貫とみなします。
- ヘッダの有無。`hasTh` が真、または 1 行目のセルがすべて文字なら有りとみなします。
- キャプションがあればデータ寄り。
- 入れ子の表が 1 つ以上ならレイアウト寄り。
- 空セル比率が 60% を超えるとレイアウト寄り。
- 全セルが空の表と空の `rows` は `unknown`（理由 `empty_table`）。

点数は 0.3 を基準に、一貫した列（最大 +0.4）、ヘッダ（+0.2）、キャプション（+0.2）を加え、入れ子の表（-0.5）、空セル比率の超過（-0.4）を引きます。0.6 以上は `data`、0.4 以下は `layout`（confidence は 1 - 点数）、その間は `unknown`（confidence は 0）です。閾値と重みは仮の既定値です。

## テスト

```
node --test components/webtable-classifier/test/*.test.mjs
```
