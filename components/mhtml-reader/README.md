# MHTML リーダー（開発版 v0.1）

MHTML（`multipart/related`）の文字列を、パートの配列に分ける純粋な部品です。Issue #68 の MHTML 部分に当たります。Node 標準のみを使い、ファイルの読み書きやネットワーク接続は行いません。

## 仕様

- `MIME-Version` と、`Content-Type` の `boundary` の両方が無い入力は `NOT_MHTML` で失敗します。
- 先頭の BOM（U+FEFF）は読まずに捨てます。ヘッダーの折り返し行は連結します。
- 境界の前の前文（プリアンブル）と、終端の後の後文（エピローグ）は無視します。
- 各パートの出力は次のとおりです。
  - `content_type`：小文字の媒体型（パラメータを除く）。無ければ `text/plain` です。
  - `content_location`・`content_id`：ヘッダーの値。無ければ `null` です。
  - `encoding`：`base64`・`quoted-printable`・`7bit`・`8bit`・`binary` のいずれかです。無ければ `7bit` です。認識しない値は `binary` として扱い、デコードしません。
  - `body_text`：テキスト型（`text/*`、`application/xml`・`application/json`・`application/javascript`・`application/xhtml+xml`・`image/svg+xml`、`+xml`・`+json` で終わる型）のみ。`base64` と `quoted-printable` は復号します。文字コードは `charset` パラメータに従い、不明なら UTF-8 とします。
  - `body_base64`：テキスト型以外のみ。`body_text` は含みません。
- 上限：入力は UTF-8 で 8MiB まで（超えたら `TOO_LARGE`）、パートは 500 個まで（超えたら `TOO_MANY_PARTS`）です。
- 入力が文字列でなければ `INVALID_INPUT` です。

## 使い方

- `readMhtml(text)`：成功時は `{ ok: true, parts: [...] }`、失敗時は `{ ok: false, reason }` を返します。

## 入出力（operation `read_mhtml`）

- 入力：`text`（MHTML の全文の文字列）。
- 出力：`parts`（上記のパートの配列）。
- 失敗時の `reason`：`INVALID_INPUT`・`TOO_LARGE`・`NOT_MHTML`・`TOO_MANY_PARTS`。

## 制限

- ネストした `multipart` は分解せず、そのままの媒体型のパートとして返します。
- バイト列の入力は受け付けず、文字列だけを受け付けます。文字列の 8bit・binary の本文は UTF-8 のバイト列として扱います。

## テスト

`node --test components/mhtml-reader/test/*.test.mjs`
