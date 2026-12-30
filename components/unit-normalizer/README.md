# unit-normalizer

「1,234.5 kg」「12 万円」「3.5%」のような単位付きの文字列を、元の文字列（original）・数値（value）・単位（unit）・欠損（missing）に分ける標準ライブラリのみの部品です。換算は行わず、推測もしません。Issue #30 の単位部分に相当します。

## 使い方

```js
import { normalizeUnit } from "./unit-normalizer.mjs";

normalizeUnit("1,234.5 kg");  // { ok:true, original:"1,234.5 kg", value:1234.5, unit:"kg", missing:false }
normalizeUnit("12 万円");      // { ok:true, original:"12 万円", value:120000, unit:"円", missing:false }
normalizeUnit("3.5%");         // { ok:true, original:"3.5%", value:3.5, unit:"%", missing:false }
normalizeUnit("-");            // { ok:true, original:"-", value:null, unit:null, missing:true }
normalizeUnit("約100");        // { ok:false, original:"約100", value:null, unit:null, missing:false, reason:"ambiguous" }
```

## 対応する表記

- 符号（`+` `-`）、桁区切りカンマ（`1,234.5`）、小数（`.5` も可）
- 全角の数字・記号（`１，２３４．５`、`％`、`ｋｇ`）は NFKC で半角にして読みます。`original` は変えません。
- 位取り語（万・億・兆）は直後の数値に掛けます（`12 万円` は 120000）。掛け算は文字列の指数表記で行い、誤差を減らします。
- 単位の別名表（小文字化して照合）:

| 正規の単位 | 表記 |
| --- | --- |
| kg | kg、キログラム |
| g | g、グラム |
| t | t、トン |
| km | km、キロメートル |
| m | m、メートル |
| cm | cm、センチメートル |
| 円 | 円 |
| % | %、パーセント |
| 人・件・個・台 | 同じ表記 |

- 欠損: 空文字・空白だけ・`-`・`－`・`—`・`–`・`ー`・`N/A`（大文字小文字を問わない）・`なし`。`missing:true`、`value:null`。

## 結果

| フィールド | 内容 |
| --- | --- |
| ok | 解釈できたら true。欠損も true |
| original | 入力の文字列（非文字列の入力は null） |
| value | 数値。欠損・失敗時は null |
| unit | 正規の単位名。単位が無ければ null |
| missing | 欠損表記なら true |
| reason | ok:false のときのみ。下表の値 |
| source | `options.source` が文字列のときのみ含める |

| reason | 意味 |
| --- | --- |
| not_string | 入力が文字列でない（original は null） |
| too_long | 入力が 1000 文字を超える |
| ambiguous | 先頭が数値でない、または数値の直後に数字・区切り・範囲記号が続く（例: `約100`、`1,2,3`、`1 234`、`1〜3`） |
| unknown_unit | 別名表にない単位が付いている（例: `12 foo`） |
| out_of_range | 数値が有限の値にならない |

## 判断点

- `null` と `undefined` の入力は欠損として扱います（`original` は空文字）。`options` が `null` や非オブジェクトの場合は既定値 `{}` として扱います。
- `%` は割合に換算せず、表記どおりの数値と単位 `%` にします（`3.5%` は 3.5 / `%`）。
- 位取り語は直後の数値にだけ掛けます。位取り語だけ（`万円`）は曖昧にします。
- 別名表にない単位は推測せず `unknown_unit` にします。表は必要に応じて増やしてください。

## Worker

- `worker.mjs` は operation `normalize_unit` を提供します。入力は `raw`（必須）と `source`（任意）です。
- 成功時は `outputs.result` に結果を入れます。失敗時は `status: failed` とし、`error.code` に reason を入れます。

## テスト

`node --test components/unit-normalizer/test/*.test.mjs`
