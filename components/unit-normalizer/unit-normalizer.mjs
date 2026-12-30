// 単位の別名表。キーは NFKC 正規化と小文字化の後の表記、値は正規の単位名。
// Map を使い、Object.prototype の名前（__proto__ など）を単位と誤認しないようにする。
const UNIT_ALIASES = new Map([
  ["kg", "kg"], ["キログラム", "kg"],
  ["g", "g"], ["グラム", "g"],
  ["t", "t"], ["トン", "t"],
  ["km", "km"], ["キロメートル", "km"],
  ["m", "m"], ["メートル", "m"],
  ["cm", "cm"], ["センチメートル", "cm"],
  ["円", "円"],
  ["%", "%"], ["パーセント", "%"],
  ["人", "人"], ["件", "件"], ["個", "個"], ["台", "台"]
]);

// 位取り語と指数（数値に掛ける 10 の累乗）。例: 12 万 = 12 × 10^4
const SCALE_EXPONENT = new Map([["万", 4], ["億", 8], ["兆", 12]]);

// 欠損を表す表記。比較は前後の空白を除き小文字化した後に行う
const MISSING_TOKENS = new Set(["", "-", "—", "–", "ー", "n/a", "なし"]);

// 解析する入力文字列の上限長（NFKC 前の長さ）。超える入力は解析せず too_long にする
const MAX_INPUT_LENGTH = 1000;

// 先頭の数値部分を読む正規表現。符号、桁区切り付きの整数または整数、任意の小数部を対象にする
const NUMBER_PATTERN = /^([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)/;

/*
{
  "責務": { "buildResult": "normalizeUnit の結果オブジェクトを、キーの順序を揃えて作る" },
  "処理": [
    "ok, original, value, unit, missing の順に値を入れる",
    "source が文字列なら結果に含める"
  ],
  "引数": {
    "fields": "ok・original・value・unit・missing・reason を持つオブジェクト",
    "source": "出典文字列。未指定なら undefined"
  },
  "戻り値": { "result": "結果オブジェクト（source が無ければ含めない）" }
}
*/
function buildResult(fields, source) {
  const result = { ok: fields.ok, original: fields.original, value: fields.value, unit: fields.unit, missing: fields.missing };
  if (fields.reason !== undefined) result.reason = fields.reason;
  if (source !== undefined) result.source = source;
  return result;
}

/*
{
  "責務": { "lookupUnit": "小文字化済みの単位表記を正規の単位名に変換する" },
  "処理": [
    "Map から表記を引く",
    "見つからなければ undefined を返す"
  ],
  "引数": { "unitText": "NFKC 正規化と小文字化の後の単位表記" },
  "戻り値": { "unit": "正規の単位名。別名表に無ければ undefined" },
  "補足": [ "Map.get を使うため、__proto__ や constructor は未登録として扱われる" ]
}
*/
function lookupUnit(unitText) {
  return UNIT_ALIASES.get(unitText);
}

/*
{
  "責務": { "normalizeUnit": "単位付きの文字列を、元の文字列・数値・単位・欠損に分けて返す" },
  "処理": [
    "options が非 null のオブジェクトでなければ既定値 {} として扱う",
    "raw が null または undefined なら空文字として欠損にする",
    "raw が文字列でなければ not_string で失敗にする",
    "上限長を超える文字列は too_long で失敗にする",
    "NFKC 正規化と前後の空白除去を行う",
    "欠損表記なら missing:true の成功にする",
    "先頭の数値を読み、直後の数値・記号は ambiguous にする",
    "直後の位取り語（万・億・兆）があれば指数を掛ける",
    "残りの単位を別名表で引き、無ければ unknown_unit にする",
    "数値を有限の値にできなければ out_of_range にする"
  ],
  "引数": {
    "raw": "単位付きの文字列（例: '1,234.5 kg'）。null・undefined は欠損扱い",
    "options": "{ source?: 出典文字列 }。null・非オブジェクトは既定値 {} として扱う"
  },
  "戻り値": {
    "result": "成功: { ok:true, original, value, unit, missing }。失敗: { ok:false, original, value:null, unit:null, missing:false, reason }。source が文字列なら含める"
  },
  "エラー": {
    "not_string": "raw が文字列でない（original は null）",
    "too_long": "raw が上限長を超える",
    "ambiguous": "先頭が数値でない、または数値の直後に別の数値や区切りが続く（例: 約100、1,2,3、1 234）",
    "unknown_unit": "別名表にない単位が付いている",
    "out_of_range": "数値が有限の値にならない"
  },
  "補足": [
    "value は表記どおりの数値で、%は割合に換算しない",
    "位取り語を掛けた値は文字列の指数表記で作り、浮動小数点の誤差を減らす",
    "例外は投げず、想定外の入力も失敗の結果として返す"
  ]
}
*/
export function normalizeUnit(raw, options) {
  // options が null や文字列などの場合は既定値として空オブジェクトを使う
  const opts = options !== null && typeof options === "object" ? options : {};
  const source = typeof opts.source === "string" ? opts.source : undefined;

  // 欠損扱いの共通形。original は空文字にする
  if (raw === undefined || raw === null) {
    return buildResult({ ok: true, original: "", value: null, unit: null, missing: true }, source);
  }

  if (typeof raw !== "string") {
    return buildResult({ ok: false, original: null, value: null, unit: null, missing: false, reason: "not_string" }, source);
  }

  if (raw.length > MAX_INPUT_LENGTH) {
    return buildResult({ ok: false, original: raw, value: null, unit: null, missing: false, reason: "too_long" }, source);
  }

  // 全角数字や全角記号を半角にし、前後の空白を除く
  const text = raw.normalize("NFKC").trim();

  if (MISSING_TOKENS.has(text.toLowerCase())) {
    return buildResult({ ok: true, original: raw, value: null, unit: null, missing: true }, source);
  }

  // 先頭に数値が無ければ推測せず曖昧として返す
  const match = NUMBER_PATTERN.exec(text);
  if (match === null) {
    return buildResult({ ok: false, original: raw, value: null, unit: null, missing: false, reason: "ambiguous" }, source);
  }

  // 数値の直後に数字・区切り（, .）・範囲記号（〜 ~ - –）が続く表記（例: 1,2,3、1 234、1〜3）は曖昧にする
  const rest = text.slice(match[0].length).trimStart();
  if (/^[\d,.〜~\-–−]/.test(rest)) {
    return buildResult({ ok: false, original: raw, value: null, unit: null, missing: false, reason: "ambiguous" }, source);
  }

  // 位取り語（万・億・兆）が先頭にあれば指数に変換し、残りを単位として扱う
  let exponent = 0;
  let remainder = rest;
  const scale = SCALE_EXPONENT.get(rest.charAt(0));
  if (scale !== undefined) {
    exponent = scale;
    remainder = rest.slice(1);
  }

  // 単位は別名表で引く。表に無ければ推測せず失敗にする
  const unitText = remainder.trim().toLowerCase();
  let unit = null;
  if (unitText !== "") {
    unit = lookupUnit(unitText);
    if (unit === undefined) {
      return buildResult({ ok: false, original: raw, value: null, unit: null, missing: false, reason: "unknown_unit" }, source);
    }
  }

  // 桁区切りを外し、指数表記の文字列を Number に渡して値を作る
  const number = Number(`${match[1]}${match[2].replace(/,/g, "")}e${exponent}`);
  if (!Number.isFinite(number)) {
    return buildResult({ ok: false, original: raw, value: null, unit: null, missing: false, reason: "out_of_range" }, source);
  }

  // -0 を 0 に揃える
  return buildResult({ ok: true, original: raw, value: number === 0 ? 0 : number, unit, missing: false }, source);
}
