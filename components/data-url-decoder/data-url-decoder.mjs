import { Buffer } from "node:buffer";

// 既定のmediatype（RFC 2397）
const DEFAULT_MIME = "text/plain;charset=US-ASCII";
// 厳格なbase64（4文字単位・末尾のパディングのみ許可）
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/*
{
  "責務": "data URL（data:[<mediatype>][;base64],<data>）を検査し、バイト列へ復号する",
  "処理": [
    "入力型・maxBytes・scheme（data:、大文字小文字を区別しない）を検査する",
    "カンマでヘッダとデータに分け、末尾の base64 指定と mediatype を解釈する",
    "データ部の論理長（%XX は1、それ以外は1文字）から、復号前に上限超過を判定する",
    "percent-encoding を復号する。不正な %XX は invalid_input",
    "base64 の場合は厳格な形式と正規形（末尾ビットが0）を検査し、復号後のサイズを再判定する"
  ],
  "引数": {
    "input": "data URL の文字列",
    "options": "{ maxBytes: 復号後に許容する最大バイト数（1以上の整数・必須） }"
  },
  "戻り値": {
    "成功": "{ ok: true, mime: string, bytes: Buffer }",
    "失敗": "{ ok: false, reason: 'not_data_url' | 'invalid_base64' | 'too_large' | 'invalid_input' | 'invalid_max_bytes' }"
  },
  "補足": [
    "例外は投げない。mediatype 省略時は text/plain;charset=US-ASCII",
    "mediatype の型部分は小文字化する。型が空でパラメータのみの場合は text/plain を補う",
    "入力型の不正は invalid_input、maxBytes の不正は invalid_max_bytes、scheme の不一致は not_data_url",
    "論理長による早期拒否は、復号後のバイト数の下限として判定するため、上限超過の入力を復号せずに返す"
  ]
}
*/
export function decodeDataUrl(input, options) {
  // 入力型の検査
  if (typeof input !== "string") {
    return fail("invalid_input");
  }
  // maxBytes の検査（必須、1以上の整数）
  const maxBytes = options !== null && typeof options === "object" ? options.maxBytes : undefined;
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    return fail("invalid_max_bytes");
  }
  // scheme の検査（data: のみ、大文字小文字を区別しない）
  if (input.slice(0, 5).toLowerCase() !== "data:") {
    return fail("not_data_url");
  }
  // ヘッダとデータの区切り（最初のカンマ）
  const comma = input.indexOf(",");
  if (comma < 0) {
    return fail("invalid_input");
  }
  const header = input.slice(5, comma);
  const dataPart = input.slice(comma + 1);

  // 末尾の base64 指定を取り出す
  const parts = header.split(";");
  let isBase64 = false;
  if (parts[parts.length - 1].trim().toLowerCase() === "base64") {
    isBase64 = true;
    parts.pop();
  }
  const mime = normalizeMime(parts);

  // 復号前の早期判定（論理長は復号後バイト数の下限、または base64 の符号化長の上限として使う）
  const units = countUnits(dataPart);
  if (units < 0) {
    return fail("invalid_input");
  }
  if (isBase64) {
    // 有効な base64 で maxBytes 以下に復号される文字列の最大長は 4 * ceil(maxBytes / 3)
    if (units > 4 * Math.ceil(maxBytes / 3)) {
      return fail("too_large");
    }
  } else if (units > maxBytes) {
    return fail("too_large");
  }

  // percent-encoding の復号
  const raw = percentDecode(dataPart);

  if (!isBase64) {
    if (raw.length > maxBytes) {
      return fail("too_large");
    }
    return { ok: true, mime, bytes: raw };
  }

  // base64 の厳格検査（ASCII 以外のバイトは不正）
  const text = raw.toString("latin1");
  if (!BASE64_PATTERN.test(text)) {
    return fail("invalid_base64");
  }
  const bytes = Buffer.from(text, "base64");
  // 末尾ビットが0の正規形だけを受け付ける
  if (bytes.toString("base64") !== text) {
    return fail("invalid_base64");
  }
  if (bytes.length > maxBytes) {
    return fail("too_large");
  }
  return { ok: true, mime, bytes };
}

/*
{
  "責務": "mediatype の部分（カンマより前、base64 指定を除いたもの）を正規化する",
  "処理": [
    "型が空の場合は既定値、パラメータがあれば text/plain に付けて返す",
    "型部分を小文字化し、パラメータの前後空白を除く"
  ],
  "引数": {
    "parts": "セミコロンで分割したヘッダの配列（先頭が型）"
  },
  "戻り値": {
    "mime": "正規化した mediatype の文字列"
  }
}
*/
function normalizeMime(parts) {
  const type = parts[0].trim();
  const params = parts
    .slice(1)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (type === "") {
    return params.length > 0 ? ["text/plain", ...params].join(";") : DEFAULT_MIME;
  }
  return [type.toLowerCase(), ...params].join(";");
}

/*
{
  "責務": "データ部の論理長を、復号せずに数える",
  "処理": [
    "%XX（16進2桁）は1、それ以外は1コードポイントを1として数える",
    "不正な %XX が見つかったら -1 を返す"
  ],
  "引数": {
    "s": "data URL のデータ部（カンマより後）"
  },
  "戻り値": {
    "units": "論理長。不正な percent-encoding の場合は -1"
  }
}
*/
function countUnits(s) {
  let units = 0;
  let i = 0;
  while (i < s.length) {
    if (s[i] === "%") {
      if (!/^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
        return -1;
      }
      i += 3;
    } else {
      i += String.fromCodePoint(s.codePointAt(i)).length;
    }
    units += 1;
  }
  return units;
}

/*
{
  "責務": "データ部の percent-encoding を復号してバイト列にする",
  "処理": [
    "%XX は1バイトへ、それ以外の文字は UTF-8 のバイト列へ変換する",
    "出力領域は入力の UTF-8 バイト長を上限として確保し、実際の長さで切り出す"
  ],
  "引数": {
    "s": "検査済み（countUnits が 0 以上）のデータ部"
  },
  "戻り値": {
    "bytes": "復号後の Buffer"
  }
}
*/
function percentDecode(s) {
  const out = Buffer.alloc(Buffer.byteLength(s, "utf8"));
  let len = 0;
  let i = 0;
  while (i < s.length) {
    if (s[i] === "%") {
      out[len++] = parseInt(s.slice(i + 1, i + 3), 16);
      i += 3;
    } else {
      const ch = String.fromCodePoint(s.codePointAt(i));
      len += out.write(ch, len, "utf8");
      i += ch.length;
    }
  }
  return out.subarray(0, len);
}

/*
{
  "責務": "失敗結果を統一した形で作る",
  "処理": ["reason を持つ失敗オブジェクトを返す"],
  "引数": {
    "reason": "失敗理由の識別子"
  },
  "戻り値": {
    "result": "{ ok: false, reason }"
  }
}
*/
function fail(reason) {
  return { ok: false, reason };
}
