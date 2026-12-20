# warc-reader

base64 で渡された解凍済みの WARC 1.0 バイト列を、記録（レコード）の配列に分けます（Issue #68）。Node.js 標準ライブラリのみを使い、ネットワークやファイル書込みは行いません。

## 使い方

```js
import { readWarc } from "./warc-reader.mjs";
const r = readWarc(dataBase64);
// 成功: { ok:true, records:[{ warc_type, target_uri, date, record_id, content_length, payload_base64 }] }
// 失敗: { ok:false, reason, record_index? }
```

- operation は `read_warc` です。入力は `data_base64`、出力は `records` です。
- `target_uri`・`date`・`record_id` は対応するヘッダーが無ければ null です。
- `WARC-Type` は値を検査せず、未知の値もそのまま返します。
- ヘッダー名は大文字小文字を区別せず、値の前後の空白は取り除きます。
- 空の入力は記録 0 件の成功です。

## 失敗理由（reason）

| reason | 意味 |
| --- | --- |
| `INVALID_INPUT` | 入力が文字列でない |
| `INVALID_BASE64` | base64 の形式が不正 |
| `GZIP_NOT_SUPPORTED` | gzip 圧縮を検出した（入力は解凍済みにする必要がある） |
| `UNSUPPORTED_VERSION` / `INVALID_VERSION_LINE` | 版行が WARC/1.0 ではない |
| `INCOMPLETE_HEADER` | ヘッダー終端（CRLF CRLF）が無い |
| `INVALID_HEADER` | コロンが無い、または名前が空・空白を含む |
| `DUPLICATE_HEADER` | 同じ名前のヘッダーが重複している |
| `MISSING_WARC_TYPE` | WARC-Type が無い、または空 |
| `INVALID_CONTENT_LENGTH` | Content-Length が無い、または十進数でない |
| `PAYLOAD_TRUNCATED` | Content-Length のバイト数だけペイロードが無い |
| `INVALID_RECORD_END` | ペイロードの後に CRLF CRLF が無い |

失敗時、`record_index` に 0 始まりの失敗したレコード番号を入れます（入力全体の失敗では省略）。

## 限界

- gzip 圧縮は扱いません。解凍済みの WARC を渡してください。
- MHTML は対象外です。WARC/1.0 以外の版も対象外です。
- ヘッダーの折り返し行は対象外です（INVALID_HEADER になります）。
- WARC-Date・WARC-Record-ID などの必須ヘッダーの形式（日時や URN）は検査しません。
- 入力サイズの上限は設けません。大きな入力は呼び出し側で制限してください。

## テスト

`node --test components/warc-reader/test/*.test.mjs`
