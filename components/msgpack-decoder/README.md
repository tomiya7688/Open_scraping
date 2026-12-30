# MessagePack デコーダー（開発版 v0.1）

MessagePack のバイト列を 1 つ復号する純粋な部品です。Issue #61 の MessagePack 部分に相当します。ネットワーク接続やファイル入出力は行いません。

## 仕様

- 入力は標準 base64 の文字列です。形式が正しくない時は `INVALID` で失敗します。
- 対応する型は nil・bool・positive/negative fixint・uint/int 8〜64・float32/64・str 8/16/32・bin 8/16/32・array 16/32・map 16/32・fixstr/fixarray/fixmap です。
- bin は base64 文字列で返します。
- 精度を保てない整数（`Number.MAX_SAFE_INTEGER` の範囲外。int64 範囲外の uint64 を含む）は、10 進数の文字列で返します。
- map のキーが文字列でない時は `JSON.stringify` した文字列をキーにします。
- map は `Object.create(null)` で作り、`__proto__` などのキーでプロトタイプを汚しません。
- 入れ子の深さは 64 までです（最上位の配列・map を深さ 1 とします）。

## 失敗の理由（reason）

- `UNSUPPORTED_EXT`：ext 型（fixext・ext・timestamp を含む）が含まれています。
- `TOO_DEEP`：入れ子の深さが 64 を超えています。
- `TRAILING_BYTES`：1 つの値を読んだ後に余りのバイトがあります。
- `INVALID`：不正な入力、途中で切れた入力、未使用の型バイト（0xc1）、不正な UTF-8 文字列、base64 の形式不正などです。

## 使い方

- `decodeMsgpack(bytes)`：`Uint8Array` を受け取り、`{ ok: true, value }` または `{ ok: false, reason }` を返します。
- `decodeMsgpackBase64(text)`：base64 文字列を受け取り、`decodeMsgpack` と同じ形式を返します。

## 入出力（operation `decode_msgpack`）

- 入力：`bytes`（標準 base64 の文字列）。文字列でない時は `INVALID_INPUT` で失敗します。
- 出力：`value`（復号した値）。失敗時は `{ ok: false, reason }` を返します。

## テスト

`node --test components/msgpack-decoder/test/*.test.mjs`
