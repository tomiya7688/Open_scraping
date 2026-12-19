# numeric-normalizer

統計・数表のセル文字列を、元の値（raw）・単位・欠損・出典を保持したまま数値へ正規化する部品です。換算や推測は行いません。

## 使い方

```js
import { normalizeCell } from "./numeric-normalizer.mjs";

normalizeCell("1,234.5");                 // { ok:true, value:1234.5, unit:null, raw:"1,234.5", missing:false }
normalizeCell("１２円", { source: "表1" }); // { ok:true, value:12, unit:"円", raw:"１２円", missing:false, source:"表1" }
normalizeCell("-");                       // { ok:true, value:null, unit:null, raw:"-", missing:true }
normalizeCell("約100");                   // { ok:false, value:null, unit:null, raw:"約100", missing:false, reason:"ambiguous" }
```

## 対応する表記

- 桁区切りカンマ（`1,234.5`）、符号、小数
- 全角数字と全角の `，．－＋`（解析時に半角へ寄せる。`raw` は変えない）
- 末尾の単位（`円`、`件`、`人`、`kg` など。文字列のまま `unit` に入れ、換算しない）と `%` / `％`
- 欠損: 空文字、`-`、`—`、`ー`、`N/A`、`n/a`、`なし`。`missing:true`、`value:null`

## 結果

| フィールド | 内容 |
| --- | --- |
| ok | 解釈できたら true |
| value | 数値。欠損・解釈不能時は null |
| unit | 末尾の単位文字列。無ければ null |
| raw | 入力の元の文字列（常に保持） |
| missing | 欠損表記なら true |
| reason | ok:false のときのみ。`not_string`（文字列以外）または `ambiguous`（解釈不能） |
| source | `options.source` を指定したときのみ含める |

## 判断点

- 単位は文字列として保持し、換算しません。`%` は割合に直さず `value` は表記どおりの数値です（`12.5%` は 12.5 / `%`）。
- 位取り語（十・百・千・万・億・兆）で始まる単位（例: `1.5万円`）は、値の意味が変わるため `ambiguous` にします。
- `約100`、`1〜3`、`1,2,3`、`1 234` などは暗黙に値を作らず `ambiguous` にします。
- 欠損の判定は前後の空白を除いた完全一致です。上記の一覧にない記号（例: 全角ハイフン以外の長音など）は欠損としません。

## テスト

```sh
node --test components/numeric-normalizer/test/numeric-normalizer.test.mjs
```

外部ライブラリは使いません。
