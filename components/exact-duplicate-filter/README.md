# 完全一致の重複フィルター（開発版 v0.1）

バイト列のSHA-256が一致する項目を同一と判定する部品です。近似重複は対象外です（Issue #35 の後続）。

## 仕様

- 入力：`{ id, bytes（Buffer または Uint8Array）, sources（任意の配列）}` の配列。
- 最初に現れた項目を代表とし、以降の同一項目は `duplicates` に `{ id, of, sources }` として入ります。削除はしません。
- 同一判定は内容のみです。ファイル名や出典の違いは区別せず、出典は代表と重複の双方から `sources` として返します。
- 不正な項目（`bytes` が無い、`id` が無い、配列でない入力）は例外にせず `rejected` に理由付きで入ります。
- 外部ライブラリは使わず、`node:crypto` のみ使用します。

## 出力

```json
{ "kept": ["a"], "duplicates": [{ "id": "b", "of": "a", "sources": [] }], "rejected": [], "sources": { "a": [] } }
```

`kept` と `duplicates` と `rejected` の合計は入力件数と一致します。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/exact-duplicate-filter/test/exact-duplicate.test.mjs`
