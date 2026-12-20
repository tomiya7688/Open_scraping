# SSE パーサー（開発版 v0.1）

Server-Sent Events（`text/event-stream`）を WHATWG の仕様に沿って解析する純粋なパーサーです。Issue #58 相当の内製部品です。ネットワーク接続は行いません。

## 仕様

- 行区切りは CRLF・LF・CR のいずれかです。CR の直後の LF は同じ区切りの一部として扱います。
- フィールドは `event`・`data`・`id`・`retry` を扱います。値の先頭の空白は 1 個だけ取り除きます。
- `data` が複数行なら改行（LF）で連結します。`data` が無い空行ではイベントを確定しません。
- `event` が無い場合は `message` にします。
- `id` は以後のイベントに引き継ぎ、NUL を含む値は無視します。
- `retry` は数字だけの値を有効にし、それ以外は無視します。
- `:` で始まる行はコメントとして無視します。先頭の BOM（U+FEFF）は取り除きます。
- 末尾の未確定イベント（空行で閉じていない部分）は捨てます。

## 使い方

- `parseSse(text)`：全文を解析し、`[{ event, data, id }]` を返します。
- `createSseParser()`：チャンクを連続して渡せるパーサーを返します。`push(chunk)` は確定したイベントを返し、`end()` は未確定の状態を捨てます。`retry` で最後の有効な retry 値（ミリ秒）を読めます。チャンク境界は任意の位置でかまいません。

## 入出力（operation `parse_sse`）

- 入力：`text`（文字列）。文字列でない時は `INVALID_INPUT` で失敗します。
- 出力：`events`（`{ event, data, id }` の配列）。
- `retry` は operation の出力に含めません。必要な場合は `createSseParser` を直接使います。

## 制限

- `retry` は operation の出力に含まれません。
- 1 つのパーサーは 1 つの接続で使ってください。再接続の制御や `Last-Event-ID` の送信は本部品の範囲外です。
- 入力は文字列だけを受け付けます。バイト列を受ける場合は、呼び出し側で UTF-8 として復号してください。

## テスト

`node --test components/sse-parser/test/*.test.mjs`
