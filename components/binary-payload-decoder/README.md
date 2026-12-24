# バイナリペイロード復号部品（開発版 v0.1）

Protobuf の wire format と、最小限の CBOR を復号する部品です。Issue #61 相当の内製部品です。

## 仕様

- 外部ライブラリは使わず、Node の標準ライブラリのみ使います。ネットワークやファイルへの書込みはしません。
- 入力は base64 文字列（JSON-RPC の `bytes_base64`）です。形式が不正なら `invalid_base64` で失敗します。
- 不正な入力は例外にせず `{ ok: false, reason }` で返します。shim はこれを `failed` の結果にし、`reason` をエラーコードにします。

### operation

| operation | 入力 | 出力 `result` |
| --- | --- | --- |
| `decode_protobuf` | `bytes_base64` | `{ fields: [...] }` |
| `decode_cbor` | `bytes_base64` | CBOR の 1 項目（中間表現） |

### Protobuf の出力

`fields` は入力順の配列です。各要素は次のとおりです。

- `field_number`（number）、`wire_type`（0・1・2・5）、`wire_type_name`（`varint` / `fixed64` / `length_delimited` / `fixed32`）
- varint と fixed64 は `value`（uint64 の 10 進文字列）
- fixed32 は `value`（number）
- length-delimited は `length` と `value_base64`。中身は解釈せず、埋め込みメッセージへは再帰しません。

### CBOR の出力（中間表現）

- 整数は `{ type: "integer", value }`。`value` は exact な 10 進文字列です。
- バイト列は `{ type: "bytes", value_base64 }`
- 文字列は `{ type: "text", value }`（厳密な UTF-8）
- 配列は `{ type: "array", items }`
- マップは `{ type: "map", entries: [{ key, value }] }`（キーは任意の型を取れます）
- 浮動小数（半精度・単精度・倍精度）は `{ type: "float", value }`。`value` は number です。NaN と Infinity も number のまま返しますが、JSON にすると `null` になります。
- 不定長の文字列・配列・マップ（追加情報 31、終端 0xff）は、定長の項目と同じ形に畳んで返します。不定長の文字列は断片ごとに厳密な UTF-8 として検査します。

1 項目の後に余りのバイトがあれば `trailing_bytes` で失敗します。

## 制限

- Protobuf の group（wire type 3・4）と CBOR のタグ（major 6）は未対応です。CBOR の単純値（false・true・null・undefined など）も未対応です。いずれも `reason` 付きで失敗します。
- CBOR の不定長の要素数は入力のバイト数で上限を見ます。終端 0xff が見つからなければ `truncated_input` で失敗します。
- Protobuf のスキーマ（型名やフィールドの意味付け）は扱いません。wire format の範囲だけです。
- CBOR の入れ子は 32 段までです（`depth_exceeded`）。
- 入力の大きさの上限は shim の 4MiB フレーム上限に従います。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は実装済みです。Host 統合は後続作業です。

## テスト

- `node --test components/binary-payload-decoder/test/*.test.mjs`
- `npm run test:components` にも含まれます（manifest の検証と worker の JSON-RPC 応答を確認します）。
