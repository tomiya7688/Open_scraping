# キャッシュ書き出しの復号（開発版 v0.1）

ユーザーが書き出したブラウザのキャッシュ（Cache Storage 相当）の JSON 書き出しを読み、エントリ一覧と警告を作る内製部品です（Issue #59 相当）。ブラウザへの直接アクセスはしません。

## 要約

- 入力は `entries`（書き出し JSON の配列）です。出力は `entries`（url・status・content_type・size_bytes の一覧）と `warnings` です。
- body 本体は返しません。body は base64 の長さと復号後のバイト数だけを使います。
- ネットワークとファイル書込みはありません（Node 標準ライブラリのみ）。

## 仕様

- `decodeEntries(inputs)`（`cache-export-decoder.mjs`）は純粋関数です。
- 入力の各エントリ：`url`（文字列）、`status`（100〜599 の整数）、`headers`（値が文字列のオブジェクト）、`body_base64`（文字列）。
- 件数の上限は 256 件です。超えたら `too_many_entries` で失敗します。
- 1 エントリの body は 1MiB（1048576 バイト）までです。base64 の長さが 1398104 文字を超えたら、また復号後のバイト数が 1MiB を超えたら `entry_too_large` で失敗します。
- `body_base64` が正規の base64 でない場合は失敗にせず、警告にします。そのエントリは `size_bytes` を `null` にし、`warnings` に `{ index, url, reason: "invalid_base64" }` を載せます。
- `content_type` は `headers` の content-type（名前は大小文字を問わない）を、パラメータを除いて小文字にした値です。無ければ `null` です。
- `entries` の出力は入力と同じ順序・同じ件数です（不正な base64 のエントリも含みます）。

## 出力

```json
{
  "entries": [
    { "url": "https://example.com/a.json", "status": 200, "content_type": "application/json", "size_bytes": 7 },
    { "url": "https://example.com/b", "status": 200, "content_type": null, "size_bytes": null }
  ],
  "warnings": [
    { "index": 1, "url": "https://example.com/b", "reason": "invalid_base64" }
  ]
}
```

## 失敗コード（reason）

`invalid_input`、`too_many_entries`、`invalid_entry`、`entry_too_large`。

- `invalid_input`：inputs がオブジェクトでない、または `entries` が配列でない。
- `too_many_entries`：件数が 256 を超える。
- `invalid_entry`：エントリがオブジェクトでない、必須項目の型が違う、`status` が範囲外、`headers` の値が文字列でない。
- `entry_too_large`：body の上限（1MiB）を超える。

## Operation

- `decode_entries`：入力 `entries`、出力 `entries`・`warnings`。

## 既知の制限

- body の中身（内容の種別や文字コード）は読みません。`content_type` は宣言された値をそのまま使います。
- ブラウザのキャッシュ領域の読み取りや、書き出し形式の生成は本部品の作業範囲外です。
- Host への登録は `components/_shared/test/host-invoke.test.mjs` の SAMPLES に 1 件だけあります。`docs/components.md` の一覧への追記は本部品の作業範囲外のため未対応です。

## テスト

`node --test components/cache-export-decoder/test/*.test.mjs`
