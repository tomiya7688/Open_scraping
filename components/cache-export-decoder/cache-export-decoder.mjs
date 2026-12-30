/*
{
  "責務": "ユーザーが書き出したブラウザのキャッシュ（Cache Storage 相当）の JSON 書き出しを読み、エントリ一覧と警告を作る（純粋関数）",
  "処理": [
    "inputs と entries の形を検査し、件数の上限（256 件）を確かめる",
    "各エントリの url・status・headers・body_base64 の形を検査する",
    "headers から content-type を取り出し、媒体種別（パラメータ除去・小文字）にする",
    "body_base64 の上限（1MiB 相当の文字数）を超えたら failed にする",
    "body_base64 を復号して size_bytes を得る。形式が不正なエントリは size_bytes を null にし、警告を付ける",
    "body 本体は出力に含めない"
  ],
  "引数": {
    "inputs": "{ entries: [ { url: string, status: integer, headers: { 名前: 値 }, body_base64: base64 文字列 } ] }"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { entries: [ { url, status, content_type, size_bytes } ], warnings: [ { index, url, reason } ] } }。失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない、または entries が配列でない",
    "too_many_entries": "entries が 256 件を超える",
    "invalid_entry": "エントリがオブジェクトでない、必須項目の型が違う、headers の値が文字列でない",
    "entry_too_large": "body_base64 の長さが 1MiB の body に相当する上限を超える"
  },
  "補足": [
    "size_bytes が null のエントリは body_base64 の形式が不正（警告の reason は invalid_base64）",
    "content_type は headers の content-type を小文字・パラメータ無しにした値。無ければ null",
    "ネットワーク・ファイル書込み・ブラウザへのアクセスは行わない"
  ]
}
*/

// 1 回の書き出しに含められるエントリ数の上限
const MAX_ENTRIES = 256;
// 1 エントリの body の上限（バイト）
const MAX_BODY_BYTES = 1024 * 1024;
// 上限のバイト数を base64 にした時の文字数（4 文字単位の正規形）
const MAX_BASE64_LENGTH = 4 * Math.ceil(MAX_BODY_BYTES / 3);
// HTTP ステータスとして許す範囲
const MIN_STATUS = 100;
const MAX_STATUS = 599;

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "isCanonicalBase64": "base64 文字列が正しい形式で、復号結果と一致するかを判定する" },
  "処理": [ "文字列の長さが 4 の倍数かを見る", "復号したバイト列を再び base64 にし、元の文字列と完全に一致するかを比べる" ],
  "引数": {
    "text": "判定する base64 文字列",
    "bytes": "text を復号した Buffer"
  },
  "戻り値": { "result": "正しい base64 なら true" },
  "補足": [ "正規表現は大きな入力でスタックを使い切るため使わない", "不正な文字は復号時に無視されるため、再エンコードの比較で弾く" ]
}
*/
function isCanonicalBase64(text, bytes) {
  // 4 文字単位でなければ base64 として不正
  if (text.length % 4 !== 0) return false;
  return bytes.toString("base64") === text;
}

/*
{
  "責務": { "isPlainObject": "値が配列でない通常のオブジェクトかを判定する" },
  "処理": [ "null・配列・オブジェクト以外を除外する" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "通常のオブジェクトなら true" }
}
*/
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": { "contentTypeOf": "headers から content-type を取り出し、媒体種別にする" },
  "処理": [
    "ヘッダー名を小文字にして content-type と一致するものを探す",
    "値の ; より後（パラメータ）を除き、前後の空白を除いて小文字にする",
    "無い、または空なら null にする"
  ],
  "引数": { "headers": "検査済みのヘッダーオブジェクト（値は文字列）" },
  "戻り値": { "result": "媒体種別の文字列、または null" }
}
*/
function contentTypeOf(headers) {
  for (const name of Object.keys(headers)) {
    if (name.toLowerCase() !== "content-type") continue;
    const mediaType = headers[name].split(";")[0].trim().toLowerCase();
    return mediaType === "" ? null : mediaType;
  }
  return null;
}

/*
{
  "責務": { "decodeEntry": "1 件のエントリを検査し、一覧の行と（必要なら）警告を作る" },
  "処理": [
    "エントリの形（url・status・headers・body_base64）を検査する",
    "body_base64 の長さが上限を超えたら entry_too_large にする",
    "正規の base64 なら復号して size_bytes を得る。不正なら size_bytes を null にし、警告を作る"
  ],
  "引数": {
    "entry": "書き出し JSON の 1 件",
    "index": "entries の中の位置（警告に載せる）"
  },
  "戻り値": { "result": "成功 { ok: true, value: { row, warning } }（warning は不正時のみ object、それ以外 null）。失敗 { ok: false, reason }" },
  "エラー": {
    "invalid_entry": "オブジェクトでない、または必須項目の型が違う",
    "entry_too_large": "body_base64 の長さが上限を超える"
  },
  "補足": [ "body は行に含めない（復号したバイト列は長さだけ使う）" ]
}
*/
function decodeEntry(entry, index) {
  if (!isPlainObject(entry)) return fail("invalid_entry");
  const { url, status, headers, body_base64: body } = entry;
  if (typeof url !== "string") return fail("invalid_entry");
  if (!Number.isInteger(status) || status < MIN_STATUS || status > MAX_STATUS) return fail("invalid_entry");
  if (!isPlainObject(headers)) return fail("invalid_entry");
  for (const name of Object.keys(headers)) {
    if (typeof headers[name] !== "string") return fail("invalid_entry");
  }
  if (typeof body !== "string") return fail("invalid_entry");

  // 復号より前に長さを検査し、大きな入力を扱わない
  if (body.length > MAX_BASE64_LENGTH) return fail("entry_too_large");

  const contentType = contentTypeOf(headers);
  // 正規の base64 でなければ size_bytes を null にして警告を付ける
  const bytes = Buffer.from(body, "base64");
  if (!isCanonicalBase64(body, bytes)) {
    return {
      ok: true,
      value: {
        row: { url, status, content_type: contentType, size_bytes: null },
        warning: { index, url, reason: "invalid_base64" }
      }
    };
  }
  // 1MiB+1 バイトは base64 の長さが上限と同じになるため、復号後のバイト数でも上限を確かめる
  if (bytes.length > MAX_BODY_BYTES) return fail("entry_too_large");
  return {
    ok: true,
    value: {
      row: { url, status, content_type: contentType, size_bytes: bytes.length },
      warning: null
    }
  };
}

/*
{
  "責務": "ユーザーが書き出したキャッシュ JSON の entries から一覧と警告を作る（純粋関数）",
  "処理": [
    "inputs と entries の形を検査する",
    "件数が 256 件を超えたら too_many_entries にする",
    "各エントリを decodeEntry で検査し、一覧と警告を順に集める",
    "途中で失敗したエントリがあれば、そこで失敗を返す"
  ],
  "引数": {
    "inputs": "{ entries: [ { url, status, headers, body_base64 } ] }"
  },
  "戻り値": {
    "result": "成功 { ok: true, value: { entries, warnings } }。失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない、または entries が配列でない",
    "too_many_entries": "entries が 256 件を超える",
    "invalid_entry": "エントリの形が不正",
    "entry_too_large": "body_base64 が 1MiB の上限を超える"
  },
  "補足": [ "body 本体は返さない", "ネットワーク・ファイル書込みは行わない" ]
}
*/
export function decodeEntries(inputs) {
  // 入力がオブジェクトで、entries が配列でなければ検査できない
  if (!isPlainObject(inputs) || !Array.isArray(inputs.entries)) {
    return fail("invalid_input");
  }
  const entries = inputs.entries;
  if (entries.length > MAX_ENTRIES) {
    return fail("too_many_entries");
  }

  const rows = [];
  const warnings = [];
  for (let index = 0; index < entries.length; index++) {
    const decoded = decodeEntry(entries[index], index);
    if (!decoded.ok) return decoded;
    rows.push(decoded.value.row);
    if (decoded.value.warning !== null) warnings.push(decoded.value.warning);
  }
  return { ok: true, value: { entries: rows, warnings } };
}
