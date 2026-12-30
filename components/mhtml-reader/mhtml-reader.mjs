// MHTML（multipart/related）を解析する純粋な部品です。Node 標準のみを使い、I/O は行いません。

// 入力の上限（UTF-8 のバイト数）。8MiB。
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
// パート数の上限。
const MAX_PARTS = 500;
// テキスト型として扱う、text/* 以外の媒体型
const EXTRA_TEXT_TYPES = new Set([
  "application/xhtml+xml",
  "application/xml",
  "application/json",
  "application/javascript",
  "image/svg+xml"
]);
// 認識する転送エンコーディング（これ以外は binary として扱う）
const KNOWN_ENCODINGS = new Set(["base64", "quoted-printable", "7bit", "8bit", "binary"]);

/*
{
  "責務": { "escapeRegExp": "文字列を正規表現の中で文字どおりに使えるようにエスケープする" },
  "処理": [ "正規表現の特殊文字の前に バックスラッシュを付ける" ],
  "引数": { "text": "エスケープする文字列（境界文字列など）" },
  "戻り値": { "escaped": "正規表現に埋め込める文字列" }
}
*/
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/*
{
  "責務": { "splitHeaderBody": "ヘッダー部と本文を、最初の空行で分ける" },
  "処理": [
    "先頭が空行なら、ヘッダー部は空にする",
    "空行が無ければ、全体をヘッダー部とし、本文は空にする",
    "空行より前をヘッダー部、後ろを本文とする"
  ],
  "引数": { "raw": "ヘッダーと本文を含む文字列" },
  "戻り値": { "result": "{ headerBlock, body } の組" }
}
*/
function splitHeaderBody(raw) {
  // 先頭に空行がある場合はヘッダーなし
  if (/^\r?\n/.test(raw)) return { headerBlock: "", body: raw.replace(/^\r?\n/, "") };
  // 最初の空行（連続する改行）を区切りにする
  const blank = /\r?\n\r?\n/.exec(raw);
  if (blank === null) return { headerBlock: raw, body: "" };
  return {
    headerBlock: raw.slice(0, blank.index),
    body: raw.slice(blank.index + blank[0].length)
  };
}

/*
{
  "責務": { "parseHeaderBlock": "ヘッダー部を名前から値への Map にする" },
  "処理": [
    "行を改行で分け、空白で始まる行は直前のヘッダーの値に連結する",
    "名前は小文字にし、値の前後の空白を取り除く",
    "同じ名前が複数あれば最初の値を使う"
  ],
  "引数": { "block": "ヘッダー部の文字列" },
  "戻り値": { "headers": "名前（小文字）から値（文字列）への Map" }
}
*/
function parseHeaderBlock(block) {
  // [名前, 値] の組を出現順に並べる（折り返し行はこの組の値に連結する）
  const entries = [];
  for (const line of block.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && entries.length > 0) {
      entries[entries.length - 1][1] += " " + line.trim();
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    entries.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]);
  }
  const headers = new Map();
  for (const [name, value] of entries) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return headers;
}

/*
{
  "責務": { "getParam": "Content-Type などの値から、指定したパラメータの値を取り出す" },
  "処理": [
    "値の先頭に区切り記号を補い、; の後ろの name=value を探す",
    "引用符付きの値は引用符の中身を、無ければ空白と ; の手前までを使う"
  ],
  "引数": {
    "value": "ヘッダーの値（例: multipart/related; boundary=\"x\"）",
    "name": "パラメータ名（例: boundary）"
  },
  "戻り値": { "param": "値の文字列。無い時や空の時は null" }
}
*/
function getParam(value, name) {
  const pattern = new RegExp(";\\s*" + name + "\\s*=\\s*(?:\"([^\"]*)\"|([^;\\s]*))", "i");
  const match = pattern.exec(";" + value);
  if (match === null) return null;
  const param = match[1] ?? match[2] ?? "";
  return param === "" ? null : param;
}

/*
{
  "責務": { "normalizeEncoding": "Content-Transfer-Encoding の値を、出力用の転送エンコーディング名にする" },
  "処理": [
    "値の前後の空白を取り除き、小文字にする",
    "既知の名前ならそのまま返す",
    "未知の名前は binary として扱う（デコードせず、生のまま返す）"
  ],
  "引数": { "raw": "Content-Transfer-Encoding の値（無い時は 7bit を渡す）" },
  "戻り値": { "encoding": "base64・quoted-printable・7bit・8bit・binary のいずれか" }
}
*/
function normalizeEncoding(raw) {
  const value = raw.trim().toLowerCase();
  return KNOWN_ENCODINGS.has(value) ? value : "binary";
}

/*
{
  "責務": { "isTextType": "媒体型がテキストとして扱えるかどうかを判定する" },
  "処理": [
    "text/ で始まる型はテキストとする",
    "xhtml・xml・json・javascript・svg などの既定の型はテキストとする",
    "+xml または +json で終わる型はテキストとする"
  ],
  "引数": { "mediaType": "小文字の媒体型（パラメータを除く）" },
  "戻り値": { "isText": "テキストとして扱うなら true" }
}
*/
function isTextType(mediaType) {
  return (
    mediaType.startsWith("text/") ||
    EXTRA_TEXT_TYPES.has(mediaType) ||
    /\+(xml|json)$/.test(mediaType)
  );
}

/*
{
  "責務": { "decodeQuotedPrintableLine": "1 行分の quoted-printable を、バイト列にする" },
  "処理": [
    "=XX（16進2桁）の部分を 1 バイトに変換する",
    "それ以外の部分は UTF-8 のバイト列にする"
  ],
  "引数": { "line": "改行を含まない 1 行の quoted-printable 文字列（末尾の = は呼び出し側で除く）" },
  "戻り値": { "bytes": "Buffer" }
}
*/
function decodeQuotedPrintableLine(line) {
  // split の奇数番目は =XX の16進2桁（キャプチャ）になる
  const pieces = line.split(/=([0-9A-Fa-f]{2})/);
  const chunks = pieces.map((piece, index) =>
    index % 2 === 1 ? Buffer.from([parseInt(piece, 16)]) : Buffer.from(piece, "utf8")
  );
  return Buffer.concat(chunks);
}

/*
{
  "責務": { "decodeQuotedPrintable": "quoted-printable の本文を、バイト列に復号する" },
  "処理": [
    "改行ごとに行を分け、行末の空白を取り除く",
    "行末が = の行は軟改行として改行を出力しない",
    "それ以外の行末は元の改行をそのまま出力する",
    "各行を decodeQuotedPrintableLine でバイト列にして連結する"
  ],
  "引数": { "text": "quoted-printable でエンコードされた本文" },
  "戻り値": { "bytes": "復号したバイト列（Buffer）" }
}
*/
function decodeQuotedPrintable(text) {
  // split のキャプチャにより、奇数番目は改行の文字列になる
  const pieces = text.split(/(\r?\n)/);
  const chunks = [];
  for (let index = 0; index < pieces.length; index += 2) {
    const line = pieces[index].replace(/[ \t]+$/, "");
    const lineBreak = pieces[index + 1] ?? "";
    const isSoftBreak = line.endsWith("=");
    chunks.push(decodeQuotedPrintableLine(isSoftBreak ? line.slice(0, -1) : line));
    if (!isSoftBreak) chunks.push(Buffer.from(lineBreak, "utf8"));
  }
  return Buffer.concat(chunks);
}

/*
{
  "責務": { "decodeBytes": "バイト列を指定した文字コードで文字列にする" },
  "処理": [
    "charset が無い時や未知の時は UTF-8 を使う",
    "復号時に置換文字で誤りを吸収する（例外にしない）"
  ],
  "引数": {
    "bytes": "復号するバイト列（Buffer）",
    "charset": "文字コードの名前（例: utf-8）。無い時は null"
  },
  "戻り値": { "text": "復号した文字列" }
}
*/
function decodeBytes(bytes, charset) {
  let decoder;
  try {
    decoder = new TextDecoder(charset || "utf-8");
  } catch {
    // 未知の文字コード名は UTF-8 として扱う
    decoder = new TextDecoder("utf-8");
  }
  return decoder.decode(bytes);
}

/*
{
  "責務": { "splitParts": "本文を境界で分け、各パートの生の文字列を集める" },
  "処理": [
    "境界行（-- と境界文字列、終端は -- を付ける）を正規表現で探す",
    "境界と境界の間をパートの生の文字列とし、先頭の改行は取り除く",
    "終端の境界に達したら、以降（エピローグ）は読まない",
    "パートが上限を超えそうなら、その時点で tooMany を返す"
  ],
  "引数": {
    "body": "最初の空行より後の本文",
    "boundary": "境界文字列（Content-Type の boundary パラメータ）"
  },
  "戻り値": { "result": "{ tooMany, raws } の組。raws はパートの生の文字列の配列" }
}
*/
function splitParts(body, boundary) {
  // 境界行は行頭にあり、直後が改行か終端である必要がある
  const pattern = new RegExp(
    "(?:^|\\r?\\n)--" + escapeRegExp(boundary) + "(--)?[ \\t]*(?=\\r?\\n|$)",
    "g"
  );
  const raws = [];
  // 直前の境界の直後の位置（未閉じのパートの開始位置）。無ければ null
  let open = null;
  let match;
  while ((match = pattern.exec(body)) !== null) {
    if (open !== null) {
      if (raws.length >= MAX_PARTS) return { tooMany: true, raws };
      raws.push(body.slice(open, match.index).replace(/^\r?\n/, ""));
    }
    // 終端の境界（-- が付く）なら、ここで打ち切る
    if (match[1] !== undefined) return { tooMany: false, raws };
    open = pattern.lastIndex;
  }
  // 終端の境界が無い場合は、残りの本文を最後のパートとして扱う
  if (open !== null) {
    if (raws.length >= MAX_PARTS) return { tooMany: true, raws };
    raws.push(body.slice(open).replace(/^\r?\n/, ""));
  }
  return { tooMany: false, raws };
}

/*
{
  "責務": { "parsePart": "1 つのパートを、出力用のオブジェクトにする" },
  "処理": [
    "ヘッダー部と本文に分ける",
    "Content-Type から媒体型（小文字）と charset を取り出す。無ければ text/plain とする",
    "Content-Transfer-Encoding を正規化する。無ければ 7bit とする",
    "テキスト型は base64 と quoted-printable を復号して body_text にする",
    "バイナリ型は base64 の文字列を body_base64 にし、それ以外はバイト列にして base64 にする"
  ],
  "引数": { "raw": "パートの生の文字列（境界の後の、ヘッダーと本文）" },
  "戻り値": {
    "part": "{ content_type, content_location, content_id, encoding, body_text } または { ..., body_base64 }"
  },
  "補足": "content_location と content_id は無ければ null。バイナリ型には body_text を含めない"
}
*/
function parsePart(raw) {
  const { headerBlock, body } = splitHeaderBody(raw);
  const headers = parseHeaderBlock(headerBlock);

  const contentTypeValue = headers.get("content-type") ?? "";
  const mediaType = contentTypeValue.split(";")[0].trim().toLowerCase() || "text/plain";
  const charset = getParam(contentTypeValue, "charset");
  const encoding = normalizeEncoding(headers.get("content-transfer-encoding") ?? "7bit");

  // 空の値は null として返す
  const nullIfEmpty = (value) => (value === undefined || value === "" ? null : value);

  const part = {
    content_type: mediaType,
    content_location: nullIfEmpty(headers.get("content-location")),
    content_id: nullIfEmpty(headers.get("content-id")),
    encoding
  };

  if (isTextType(mediaType)) {
    if (encoding === "base64") {
      part.body_text = decodeBytes(Buffer.from(body.replace(/\s+/g, ""), "base64"), charset);
    } else if (encoding === "quoted-printable") {
      part.body_text = decodeBytes(decodeQuotedPrintable(body), charset);
    } else {
      // 7bit・8bit・binary（未知を含む）は文字列をそのまま使う
      part.body_text = body;
    }
    return part;
  }

  if (encoding === "base64") {
    // 既に base64 なので、空白だけ取り除いて使う
    part.body_base64 = body.replace(/\s+/g, "");
  } else if (encoding === "quoted-printable") {
    part.body_base64 = decodeQuotedPrintable(body).toString("base64");
  } else {
    part.body_base64 = Buffer.from(body, "utf8").toString("base64");
  }
  return part;
}

/*
{
  "責務": { "readMhtml": "MHTML 文字列を解析し、パートの配列を返す" },
  "処理": [
    "入力が文字列でなければ INVALID_INPUT を返す",
    "UTF-8 のバイト数が 8MiB を超えれば TOO_LARGE を返す",
    "先頭の BOM を取り除き、ヘッダー部を読む",
    "MIME-Version が無い、または boundary が無ければ NOT_MHTML を返す",
    "境界でパートに分け、上限を超えれば TOO_MANY_PARTS を返す",
    "各パートを parsePart で変換して返す"
  ],
  "引数": { "text": "MHTML の全文（文字列）" },
  "戻り値": {
    "ok": "成功なら { ok: true, parts: [...] }、失敗なら { ok: false, reason }",
    "reason": "INVALID_INPUT・TOO_LARGE・NOT_MHTML・TOO_MANY_PARTS のいずれか"
  },
  "副作用": "なし（外部への I/O を行わない）"
}
*/
export function readMhtml(text) {
  if (typeof text !== "string") return { ok: false, reason: "INVALID_INPUT" };
  if (Buffer.byteLength(text, "utf8") > MAX_INPUT_BYTES) return { ok: false, reason: "TOO_LARGE" };

  // 先頭の BOM（U+FEFF）は読まずに捨てる
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const { headerBlock, body } = splitHeaderBody(source);
  const headers = parseHeaderBlock(headerBlock);
  const boundary = getParam(headers.get("content-type") ?? "", "boundary");

  if (!headers.has("mime-version") || boundary === null) {
    return { ok: false, reason: "NOT_MHTML" };
  }

  const split = splitParts(body, boundary);
  if (split.tooMany) return { ok: false, reason: "TOO_MANY_PARTS" };

  return { ok: true, parts: split.raws.map(parsePart) };
}
