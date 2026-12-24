// Windows の予約名（拡張子を除いた部分と一致すると問題になる名前、大文字で比較する）
const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/;
// 保存名の最大長（コードポイント数）
const MAX_NAME_LENGTH = 200;
// 残してよい拡張子の最大長（ドットを含む、コードポイント数）
const MAX_EXTENSION_LENGTH = 16;
// 候補がすべて使えない時の既定の名前
const DEFAULT_NAME = "download";
// contentType から補う拡張子の対応表
const EXTENSION_BY_MIME = new Map([
  ["text/plain", ".txt"],
  ["application/json", ".json"],
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["application/pdf", ".pdf"],
]);

/*
{
  "責務": "取得した応答から、安全な保存ファイル名を決める（純粋関数・例外を投げない）",
  "処理": [
    "Content-Disposition の filename*（RFC 5987、UTF-8 のみ）、filename、URL のパス末尾、fallback の順に候補を集める",
    "候補を先頭から順に安全化し、空にならない最初の候補を採用する。すべて空なら download を使う",
    "安全化は、パス区切りの置換、制御文字の除去、Windows で使えない記号の置換、先頭と末尾のドットと空白の除去、予約名の回避",
    "拡張子が無い時だけ contentType から拡張子を補う",
    "長さが 200 を超えたら、拡張子を残して基底名を切る"
  ],
  "引数": {
    "input": "{ contentDisposition?: string, url?: string, contentType?: string, fallback?: string }。非オブジェクトは空として扱う。各値は文字列以外なら無視する"
  },
  "戻り値": "安全化済みの保存ファイル名（文字列、空にはならない）",
  "エラー": "例外は投げない。不正な filename* や不正な URL は、その候補を飛ばして次の候補へ進める",
  "補足": [
    "filename* は charset が UTF-8 の時だけ採用し、パーセント復号に失敗したら無効とする",
    "拡張子の補完は最終候補に対して行い、fallback や download にも適用する"
  ]
}
*/
export function resolveDownloadFilename(input) {
  // 入力がオブジェクトでなければ、すべての候補を空として扱う
  const source = input !== null && typeof input === "object" ? input : {};

  // Content-Disposition から filename* と filename を取り出す
  const { starName, plainName } = parseContentDisposition(source.contentDisposition);

  // 優先順に並べた候補（無効なものは undefined）
  const candidates = [
    starName === undefined ? undefined : decodeExtValue(starName),
    plainName,
    lastPathSegment(source.url),
    typeof source.fallback === "string" ? source.fallback : undefined,
  ];

  // 空にならない最初の候補を安全化して採用する
  let name = "";
  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      continue;
    }
    name = sanitizeName(candidate);
    if (name !== "") {
      break;
    }
  }
  if (name === "") {
    name = DEFAULT_NAME;
  }

  // 拡張子が無い時だけ contentType から補い、最後に長さを制限する
  name = completeExtension(name, source.contentType);
  return truncateName(name, MAX_NAME_LENGTH);
}

/*
{
  "責務": "Content-Disposition ヘッダから filename* と filename の生の値を取り出す",
  "処理": [
    "先頭の disposition type を読み飛ばし、引用符の中の ; を区切りとして扱ってパラメータに分ける",
    "キー名は大文字小文字を区別せず、最初に出現したものを採用する",
    "引用符で囲まれた値は引用符を外し、バックスラッシュによるエスケープを戻す"
  ],
  "引数": {
    "value": "Content-Disposition ヘッダの値（文字列以外は無視する）"
  },
  "戻り値": "{ starName?: string, plainName?: string }。見つからないキーは undefined"
}
*/
function parseContentDisposition(value) {
  const result = { starName: undefined, plainName: undefined };
  if (typeof value !== "string") {
    return result;
  }
  // 先頭は disposition type（inline / attachment など）なので読み飛ばす
  const parts = splitParameters(value).slice(1);
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) {
      continue;
    }
    const key = part.slice(0, eq).trim().toLowerCase();
    const raw = unquote(part.slice(eq + 1).trim());
    if (key === "filename*" && result.starName === undefined) {
      result.starName = raw;
    } else if (key === "filename" && result.plainName === undefined) {
      result.plainName = raw;
    }
  }
  return result;
}

/*
{
  "責務": "ヘッダの値を、引用符の外にある ; で分ける",
  "処理": [
    "引用符の内側では ; を区切りとみなさない",
    "引用符の中のバックスラッシュは、次の1文字と一緒に読み飛ばす"
  ],
  "引数": {
    "header": "Content-Disposition ヘッダの値"
  },
  "戻り値": "分割後の文字列の配列（空の要素を含むことがある）"
}
*/
function splitParameters(header) {
  const parts = [];
  let current = "";
  let inQuote = false;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    // 引用符の中のエスケープ文字は、次の文字とまとめて残す
    if (inQuote && ch === "\\" && i + 1 < header.length) {
      current += ch + header[i + 1];
      i++;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
    }
    if (ch === ";" && !inQuote) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

/*
{
  "責務": "引用符で囲まれた値から引用符とエスケープを外す",
  "処理": [
    "前後が二重引用符の時だけ外し、中のバックスラッシュ付き文字は文字そのものに戻す"
  ],
  "引数": {
    "value": "パラメータの値"
  },
  "戻り値": "引用符を外した文字列"
}
*/
function unquote(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return value;
}

/*
{
  "責務": "RFC 5987 の ext-value（charset'language'value）を UTF-8 として復号する",
  "処理": [
    "charset は UTF-8 のみ許可する（大文字小文字は区別しない）",
    "値はパーセント復号し、不正な UTF-8 や不正な %XX は無効とする"
  ],
  "引数": {
    "value": "filename* の値"
  },
  "戻り値": "復号後の文字列。形式や charset が不正なら undefined"
}
*/
function decodeExtValue(value) {
  const match = /^([^']*)'([^']*)'(.*)$/s.exec(value);
  if (match === null) {
    return undefined;
  }
  if (match[1].toLowerCase() !== "utf-8") {
    return undefined;
  }
  try {
    return decodeURIComponent(match[3]);
  } catch {
    return undefined;
  }
}

/*
{
  "責務": "URL のパス末尾のセグメントを取り出す",
  "処理": [
    "URL として解析できない時は undefined を返す",
    "パスを / で分け、空でない最後のセグメントを使う",
    "パーセント復号を試し、失敗したら元の文字列を使う"
  ],
  "引数": {
    "url": "取得元の URL（文字列以外は無視する）"
  },
  "戻り値": "パス末尾の文字列。取り出せない時は undefined"
}
*/
function lastPathSegment(url) {
  if (typeof url !== "string") {
    return undefined;
  }
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return undefined;
  }
  const segments = pathname.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) {
    return undefined;
  }
  const last = segments[segments.length - 1];
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/*
{
  "責務": "1つの候補名を、保存名として安全な形に整える",
  "処理": [
    "パス区切り（/ と \\）を _ に置き換える",
    "制御文字（C0・DEL・C1）を除去する",
    "Windows で使えない記号 < > : \" | ? * を _ に置き換える",
    "前後の空白と先頭のドット、末尾のドットと空白を除去する",
    "拡張子を除いた部分が予約名（CON, PRN, AUX, NUL, COM1-9, LPT1-9）なら先頭に _ を付ける"
  ],
  "引数": {
    "raw": "候補の文字列"
  },
  "戻り値": "安全化後の文字列。空になることがある"
}
*/
function sanitizeName(raw) {
  // パス区切りを置換し、制御文字と Windows で使えない記号を処理する
  let name = raw.replace(/[\\/]/g, "_");
  name = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  name = name.replace(/[<>:"|?*]/g, "_");

  // 先頭の空白とドット、末尾のドットと空白を除く
  name = name.replace(/^[\s.]+/, "").replace(/[\s.]+$/, "");
  if (name === "") {
    return "";
  }

  // 予約名は拡張子を除いた部分で判定し、一致したら _ を付けて回避する
  const dot = name.indexOf(".");
  const stem = (dot < 0 ? name : name.slice(0, dot)).trim().toUpperCase();
  if (WINDOWS_RESERVED_NAME.test(stem)) {
    name = "_" + name;
  }
  return name;
}

/*
{
  "責務": "拡張子が無い名前に、contentType に対応する拡張子を補う",
  "処理": [
    "拡張子（先頭以外のドットを含む）があれば変更しない",
    "contentType の型部分（パラメータを除き小文字化）を表から引き、対応があれば付ける"
  ],
  "引数": {
    "name": "安全化済みの保存名",
    "contentType": "応答の Content-Type（文字列以外は無視する）"
  },
  "戻り値": "拡張子を補った保存名"
}
*/
function completeExtension(name, contentType) {
  // 先頭以外のドットがあれば、拡張子ありとみなす
  if (name.lastIndexOf(".") > 0) {
    return name;
  }
  if (typeof contentType !== "string") {
    return name;
  }
  const mime = contentType.split(";")[0].trim().toLowerCase();
  const extension = EXTENSION_BY_MIME.get(mime);
  return extension === undefined ? name : name + extension;
}

/*
{
  "責務": "保存名を最大長以内に切り詰める。拡張子は残す",
  "処理": [
    "コードポイント数で長さを数え、上限以内ならそのまま返す",
    "拡張子が短い（最大16文字以内）時は、基底名を切ってから拡張子を付け直す",
    "切った後の末尾のドットと空白を除く"
  ],
  "引数": {
    "name": "保存名",
    "max": "最大長（コードポイント数）"
  },
  "戻り値": "最大長以内の保存名"
}
*/
function truncateName(name, max) {
  const chars = Array.from(name);
  if (chars.length <= max) {
    return name;
  }
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    const extension = Array.from(name.slice(dot));
    if (extension.length <= MAX_EXTENSION_LENGTH && extension.length < max) {
      const stem = Array.from(name.slice(0, dot))
        .slice(0, max - extension.length)
        .join("")
        .replace(/[\s.]+$/, "");
      if (stem !== "") {
        return stem + extension.join("");
      }
    }
  }
  return chars.slice(0, max).join("").replace(/[\s.]+$/, "");
}
