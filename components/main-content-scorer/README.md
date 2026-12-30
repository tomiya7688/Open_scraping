# 本文スコアリング（classical 部分・開発版 v0.1）

簡略化したブロック列を、リンク密度と本文長などの規則で「本文」と「ノイズ」に分類する部品です。Issue #49 のうち classical 部分にあたります。

## 仕様

- HTML解析は行いません。入力は呼び出し側が用意した簡略化ブロック `{ text, linkTextLength, tagName }` の配列を前提とします。
- 判定は入力順に次の順で行います。該当した時点で除外します。
  1. `empty`：`text` が空白のみ
  2. `boilerplate_tag`：`tagName` が `nav` / `footer` / `aside` / `header`（大文字小文字は区別しない）
  3. `too_short`：`text`（前後の空白を除く）の長さが `minTextLength` 未満（既定 25）
  4. `link_dense`：`linkTextLength / text長` が `maxLinkDensity` を超える（既定 0.33）
- 上記以外は本文として `kept` に入ります。
- 補助として `invalid_block`（ブロックがオブジェクトでない）を返します。
- 通信・ファイル書込は行いません。純粋関数です。

## API

```js
import { scoreBlocks, joinKept } from "./main-content-scorer.mjs";

const { kept, dropped } = scoreBlocks(blocks, { minTextLength: 25, maxLinkDensity: 0.33 });
const body = joinKept(blocks, kept);
```

- `scoreBlocks(blocks, options)` は `{ kept: [index...], dropped: [{ index, reason }] }` を返します。`blocks` が配列でない場合は `TypeError` を投げます。
- `joinKept(blocks, kept)` は採用ブロックの `text` を入力順に改行で連結します。

## 注意

- neural fallback（CETR / jusText / NeuScraper 系の学習モデル判定）は未実装です。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/main-content-scorer/test/*.test.mjs`
