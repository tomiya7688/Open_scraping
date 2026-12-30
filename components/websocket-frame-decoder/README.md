# WebSocket フレーム解析（開発版 v0.1）

RFC 6455 の WebSocket フレームを先頭から順に解析する純粋な部品です。Issue #58 の WebSocket 部分に相当する内製部品です。ネットワーク接続や I/O は行いません。

## 仕様

- 入力は base64 文字列です。base64 として正しくない文字列は `INVALID_BASE64` で失敗します。
- 長さは 7bit・16bit・64bit の拡張長に対応します。64bit 長の最上位ビットが立つ場合は `INVALID_LENGTH` にします。
- マスクがあればマスクキーでペイロードを復元します。
- RSV1〜RSV3 のいずれかが立つフレームは `RESERVED_BITS` で失敗します。予約済みのオペコードは `RESERVED_OPCODE` で失敗します。
- 制御フレーム（オペコード 8 以上）の長さが 125 を超える場合は `CONTROL_FRAME_TOO_LARGE` で失敗します。
- ペイロードが 1MiB（1,048,576 バイト）を超える場合は `TOO_LARGE` で失敗します。宣言された長さで判定するため、本体を読む前に失敗します。
- 途中で切れたヘッダーやペイロードは `INCOMPLETE_FRAME` で失敗します。
- オペコード 1（テキスト）のペイロードは UTF-8 として厳密に復号し、不正な場合は `INVALID_UTF8` で失敗します。
- 空文字の入力は、フレームが 0 件の成功として扱います。

## 出力

各フレームは次の形です。

- `fin`：FIN ビット（真偽値）
- `opcode`：オペコード（数値）
- `masked`：MASK ビット（真偽値）
- `payload_text`：オペコードが 1 の時だけの UTF-8 文字列
- `payload_base64`：それ以外のオペコードのペイロード（base64）

## 使い方

- `decodeFrames(base64)`：成功時は `{ ok: true, frames }`、失敗時は `{ ok: false, reason }` を返します。

## 入出力（operation `decode_frames`）

- 入力：`bytes`（base64 文字列）。文字列でない時は `INVALID_INPUT` で失敗します。
- 出力：`frames`（上記のフレームの配列）。
- 失敗時は、解析関数が返した `reason` をエラーコードとして返します。

## 制限

- 拡張（RSV ビットを使う拡張）には対応しません。
- 断片化されたメッセージの結合は行いません。各フレームを個別に返します。
- 1 フレームのペイロードは 1MiB までです。

## テスト

`node --test components/websocket-frame-decoder/test/*.test.mjs`
