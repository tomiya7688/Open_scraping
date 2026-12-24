// WARC 1.0 の記録を読む純粋関数の集まり。ネットワークやファイルは使わない（Issue #68）。
import { gunzipSync } from "node:zlib";

// WARC 1.0 の版行。これ以外の版は対象外にする
const WARC_VERSION_LINE = "WARC/1.0";
// 行の区切り
const CRLF = "\r\n";
// ヘッダー終端、およびレコード末尾の区切り（どちらも CRLF CRLF）
const DOUBLE_CRLF = Buffer.from("\r\n\r\n", "ascii");
// base64 として許す文字だけを含むかの確認（パディングは末尾の = のみ）
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
// Content-Length として許す十進数の形式
const CONTENT_LENGTH_PATTERN = /^\d+$/;
// gzip の既定の展開後サイズ上限（64 MiB）。圧縮爆弾対策
const DEFAULT_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;

/*
{
  "責務": { "fail": "reason 付きの失敗結果を作る" },
  "処理": [ "ok:false と reason を入れたオブジェクトを返す", "record_index があれば添える" ],
  "引数": {
    "reason": "失敗理由の安定したコード",
    "recordIndex": "失敗したレコードの 0 始まりの番号。レコード外の失敗では省略"
  },
  "戻り値": { "result": "{ ok: false, reason, record_index? }" }
}
*/
function fail(reason, recordIndex) {
  const result = { ok: false, reason };
  if (recordIndex !== undefined) result.record_index = recordIndex;
  return result;
}

/*
{
  "責務": { "decodeBase64": "base64 文字列を厳密に検査してバイト列にする" },
  "処理": [
    "文字列でなければ INVALID_INPUT にする",
    "使える文字とパディングの形、長さが 4 の倍数かを確かめる",
    "通ったものだけ Buffer にする"
  ],
  "引数": { "text": "base64 文字列。空文字は空のバイト列とみなす" },
  "戻り値": { "result": "成功時は { ok: true, bytes: Buffer }、失敗時は { ok: false, reason }" },
  "エラー": { "INVALID_INPUT": "文字列でない", "INVALID_BASE64": "形式が base64 でない" }
}
*/
function decodeBase64(text) {
  if (typeof text !== "string") return fail("INVALID_INPUT");
  if (text.length === 0) return { ok: true, bytes: Buffer.alloc(0) };
  if (text.length % 4 !== 0 || !BASE64_PATTERN.test(text)) return fail("INVALID_BASE64");
  return { ok: true, bytes: Buffer.from(text, "base64") };
}

/*
{
  "責務": { "isGzipAt": "指定位置が gzip のマジックバイト（1f 8b）で始まるかを調べる" },
  "処理": [ "位置から 2 バイトが 0x1f 0x8b かを比べる" ],
  "引数": {
    "bytes": "対象のバイト列",
    "start": "調べる先頭位置"
  },
  "戻り値": { "result": "gzip の先頭なら true、そうでなければ false" }
}
*/
function isGzipAt(bytes, start) {
  return bytes.length >= start + 2 && bytes[start] === 0x1f && bytes[start + 1] === 0x8b;
}

/*
{
  "責務": { "parseHeaderBlock": "版行と名前:値のヘッダー行を読み、ヘッダーの Map を作る" },
  "処理": [
    "1 行目が WARC/1.0 かを確かめる",
    "以降の各行を最初の : で名前と値に分ける",
    "名前は小文字にして比べ、同じ名前の重複は DUPLICATE_HEADER にする",
    "値の前後の空白は取り除く"
  ],
  "引数": { "text": "版行からヘッダー終端直前までの文字列（CRLF 区切り）" },
  "戻り値": { "result": "成功時は { ok: true, headers: Map }、失敗時は { ok: false, reason }" },
  "エラー": {
    "UNSUPPORTED_VERSION": "WARC/ で始まるが WARC/1.0 ではない",
    "INVALID_VERSION_LINE": "版行が WARC/ で始まらない",
    "INVALID_HEADER": "コロンが無い、または名前が空・空白を含む",
    "DUPLICATE_HEADER": "同じ名前のヘッダーが 2 回以上ある"
  },
  "補足": [ "ヘッダーの折り返し行は対象外とし、INVALID_HEADER にする" ]
}
*/
function parseHeaderBlock(text) {
  const lines = text.split(CRLF);
  const versionLine = lines[0];
  if (versionLine !== WARC_VERSION_LINE) {
    return fail(versionLine.startsWith("WARC/") ? "UNSUPPORTED_VERSION" : "INVALID_VERSION_LINE");
  }

  // 小文字の名前から値への対応
  const headers = new Map();
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    if (colon <= 0) return fail("INVALID_HEADER");
    const name = line.slice(0, colon);
    if (/\s/.test(name)) return fail("INVALID_HEADER");
    const key = name.toLowerCase();
    if (headers.has(key)) return fail("DUPLICATE_HEADER");
    headers.set(key, line.slice(colon + 1).trim());
  }
  return { ok: true, headers };
}

/*
{
  "責務": { "parseRecord": "位置 start から 1 件の WARC 記録を切り出す" },
  "処理": [
    "gzip の先頭なら GZIP_NOT_SUPPORTED にする",
    "ヘッダー終端 CRLF CRLF を探し、版行とヘッダーを読む",
    "WARC-Type と Content-Length を必須として確かめる",
    "Content-Length の長さだけペイロードを切り出す",
    "直後に CRLF CRLF があることを確かめ、次の記録の開始位置を返す"
  ],
  "引数": {
    "bytes": "解凍済みの WARC 全体のバイト列",
    "start": "記録の先頭位置",
    "index": "この記録の 0 始まりの番号（失敗時の報告用）"
  },
  "戻り値": {
    "result": "成功時は { ok: true, record, next }。next は次の記録の先頭位置。失敗時は { ok: false, reason, record_index }"
  },
  "フィールド": {
    "record": "{ warc_type, target_uri, date, record_id, content_length, payload_base64 }。任意ヘッダーが無ければ null"
  },
  "エラー": {
    "GZIP_NOT_SUPPORTED": "gzip 圧縮されている",
    "INCOMPLETE_HEADER": "ヘッダー終端が無い",
    "MISSING_WARC_TYPE": "WARC-Type が無い、または空",
    "INVALID_CONTENT_LENGTH": "Content-Length が無い、または十進数ではない",
    "PAYLOAD_TRUNCATED": "Content-Length のバイト数だけペイロードが無い",
    "INVALID_RECORD_END": "ペイロードの後に CRLF CRLF が無い"
  },
  "補足": [ "WARC-Type の値は検査せず、未知の値もそのまま返す" ]
}
*/
function parseRecord(bytes, start, index) {
  if (isGzipAt(bytes, start)) return fail("GZIP_NOT_SUPPORTED", index);

  const headerEnd = bytes.indexOf(DOUBLE_CRLF, start);
  if (headerEnd < 0) return fail("INCOMPLETE_HEADER", index);

  const parsedHeaders = parseHeaderBlock(bytes.subarray(start, headerEnd).toString("utf8"));
  if (!parsedHeaders.ok) return fail(parsedHeaders.reason, index);
  const headers = parsedHeaders.headers;

  const warcType = headers.get("warc-type");
  if (warcType === undefined || warcType === "") return fail("MISSING_WARC_TYPE", index);

  const lengthText = headers.get("content-length");
  if (lengthText === undefined || !CONTENT_LENGTH_PATTERN.test(lengthText)) {
    return fail("INVALID_CONTENT_LENGTH", index);
  }
  const contentLength = Number(lengthText);
  if (!Number.isSafeInteger(contentLength)) return fail("INVALID_CONTENT_LENGTH", index);

  const payloadStart = headerEnd + DOUBLE_CRLF.length;
  const payloadEnd = payloadStart + contentLength;
  if (payloadEnd > bytes.length) return fail("PAYLOAD_TRUNCATED", index);

  // レコードの末尾は CRLF CRLF でなければならない
  if (!bytes.subarray(payloadEnd, payloadEnd + DOUBLE_CRLF.length).equals(DOUBLE_CRLF)) {
    return fail("INVALID_RECORD_END", index);
  }

  const record = {
    warc_type: warcType,
    target_uri: headers.get("warc-target-uri") ?? null,
    date: headers.get("warc-date") ?? null,
    record_id: headers.get("warc-record-id") ?? null,
    content_length: contentLength,
    payload_base64: bytes.subarray(payloadStart, payloadEnd).toString("base64")
  };
  return { ok: true, record, next: payloadEnd + DOUBLE_CRLF.length };
}

/*
{
  "責務": { "inflateIfGzip": "先頭が gzip のマジックバイトなら展開し、それ以外はそのまま返す" },
  "処理": [
    "先頭が 1f 8b でなければ入力をそのまま成功として返す",
    "gunzipSync の maxOutputLength に上限を渡して展開する",
    "上限を超えた展開は TOO_LARGE として報告する（圧縮爆弾対策）",
    "それ以外の展開失敗は INVALID_GZIP として報告し、例外は投げない"
  ],
  "引数": {
    "bytes": "展開前のバイト列（gzip かもしれない入力）",
    "maxBytes": "展開後サイズの上限（バイト）"
  },
  "戻り値": {
    "result": "成功時は { ok: true, bytes }（bytes は展開後、または入力そのもの）。失敗時は { ok: false, reason: \"invalid_gzip\" | \"too_large\" }"
  },
  "エラー": {
    "invalid_gzip": "gzip として展開できない（壊れている、または途中で切れている）",
    "too_large": "展開後のサイズが maxBytes を超えた"
  },
  "副作用": "なし（入力を変更しない）"
}
*/
function inflateIfGzip(bytes, maxBytes) {
  if (!isGzipAt(bytes, 0)) return { ok: true, bytes };
  try {
    // maxOutputLength を超えると ERR_BUFFER_TOO_LARGE の例外になる
    return { ok: true, bytes: gunzipSync(bytes, { maxOutputLength: maxBytes }) };
  } catch (error) {
    if (error && error.code === "ERR_BUFFER_TOO_LARGE") return { ok: false, reason: "too_large" };
    return { ok: false, reason: "invalid_gzip" };
  }
}

/*
{
  "責務": { "readWarc": "base64 で渡された WARC のバイト列を、gzip なら展開してから記録の配列に分ける" },
  "処理": [
    "dataBase64 を厳密に base64 として復号する",
    "先頭が gzip なら inflateIfGzip で展開する（上限超過・展開失敗は reason を返す）",
    "先頭から記録を順に parseRecord で切り出す",
    "全記録を読み終えたら records を返す",
    "空の入力は記録 0 件の成功とする",
    "非圧縮の入力は従来どおり展開を通さずに読む"
  ],
  "引数": {
    "dataBase64": "WARC 全体の base64 文字列（非圧縮、または gzip 圧縮のもの）",
    "options": "省略可。{ maxDecompressedBytes }。展開後サイズの上限。省略時は 64 MiB"
  },
  "戻り値": {
    "result": "成功時は { ok: true, records: [{ warc_type, target_uri, date, record_id, content_length, payload_base64 }] }。失敗時は { ok: false, reason, record_index? }"
  },
  "エラー": {
    "INVALID_INPUT": "文字列でない",
    "INVALID_BASE64": "base64 の形式が不正",
    "invalid_gzip": "gzip の先頭だが展開できない",
    "too_large": "展開後のサイズが上限を超えた",
    "GZIP_NOT_SUPPORTED": "展開後の内容がさらに gzip である（二重圧縮）",
    "その他": "parseRecord と同じ reason"
  },
  "副作用": "なし（入力を変更しない）",
  "補足": [ "MHTML は対象外", "WARC/1.0 以外の版は対象外" ]
}
*/
export function readWarc(dataBase64, options = {}) {
  const decoded = decodeBase64(dataBase64);
  if (!decoded.ok) return decoded;

  const maxBytes = options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const inflated = inflateIfGzip(decoded.bytes, maxBytes);
  if (!inflated.ok) return inflated;

  const bytes = inflated.bytes;
  const records = [];
  let position = 0;
  while (position < bytes.length) {
    const parsed = parseRecord(bytes, position, records.length);
    if (!parsed.ok) return parsed;
    records.push(parsed.record);
    position = parsed.next;
  }
  return { ok: true, records };
}
