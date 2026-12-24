# cdx-response-parser

## 要約

Internet Archive の CDX 応答（JSON 配列）を解析する純粋関数の部品です。HTTP 通信は行わず、例外も投げず、結果を戻り値で返します。（Issue #67 の一部）

## 入力

`parseCdxResponse({ body })`

- `body`: CDX の JSON 配列応答の文字列。先頭行が列名の配列、以降が行の配列です。

## 出力

- 成功: `{ ok: true, records: [{ urlkey, timestamp, original, mimetype, statuscode, digest, length }] }`
- 失敗: `{ ok: false, reason }`

| reason | 意味 |
| --- | --- |
| `invalid_input` | body が文字列でない、JSON として解析できない、配列でない |
| `empty` | 配列が空、または列名の行だけで行が無い |
| `malformed_row` | 行の列数が列名と合わない、timestamp が 14 桁の数字でない、必須列が無い |

## 変換の規則

- `timestamp` は 14 桁の数字（YYYYMMDDhhmmss）であることが必須です。
- `statuscode` と `length` は数字だけの値を数値にし、それ以外は `null` にします。
- 1 行でも不正な行があれば、その行だけを落とさず全体を `malformed_row` とします。

## 試験

```
node --test components/cdx-response-parser/test/*.test.mjs
```
