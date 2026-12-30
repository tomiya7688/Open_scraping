# Wrapper maintenance：複数fingerprintによる照合（開発版 v0.1）

保存時の fingerprint を新しいDOM木の中で探し、selector が壊れたかを判定する部品です（Issue #53 の照合部分）。

**自動修復は行いません。** 最も近いノードを「修復候補」として提示するだけで、selectorの書き換えや保存済みデータの変更は行いません。採否は利用者が判断します。

## 仕様

- 入力の木：`{ tag, attrs, text, children }` のノード木。`attrs.class` は空白区切りのクラス文字列です。
- fingerprint：`{ tag, classes: [], textHint, path: [tag...] }`。
- 一致度（最大6点）：
  - `tag` 一致：2点
  - `classes` の共通割合：最大2点（指紋のクラス数に対する一致数の割合）
  - `textHint` がノードの `text` に含まれる：1点
  - `path` 末尾一致：1点（対象ノードの根からのタグ列の末尾が `path` と並びまで一致）
- 同点は、木を前順（親が先、子は記述順）に走査して先に現れたノードを採用します。
- 最良スコアが `minScore`（既定 3）未満なら候補なしとします。

## 関数

| 関数 | 戻り値 |
| --- | --- |
| `findBestMatch(tree, fingerprint, minScore = 3)` | 一致時 `{ ok: true, node, path, score }`。不一致時 `{ ok: false, reason: "not_found" }` |
| `detectBreakage(tree, fingerprint, minScore = 3)` | 一致時 `{ broken: false }`。不一致時 `{ broken: true, reason: "selector_drift" }` |

`path` は根から対象ノードまでのタグ配列です。

## 注意

- Node 標準のみを使います。通信・ファイル書込は行いません。
- 入力木は変更しません。不正なノード（オブジェクトでない、`tag` が文字列でない）は候補から除外し、その子孫も辿りません。
- `fingerprint` がオブジェクトでない場合や `minScore` が数値でない場合は `TypeError` を投げます。
- `manifest.json` は契約の宣言のみです。`runtime`（worker）は未実装のため記載していません。Host統合は後続作業です。

## テスト

`node --test components/wrapper-repair/test/*.test.mjs`
