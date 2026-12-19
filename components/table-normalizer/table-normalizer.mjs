/*
{
  "責務": "取得済みの表データ（文字列の二次元配列）を分類し、ヘッダ付きのレコード配列へ正規化する",
  "処理": "HTMLは解析せず、呼び出し側が用意した rows（string[][]）だけを扱う。classifyTable は空・1列・全セル空を除外したうえで、ヘッダ行の後の行に数値・日付らしいセルが多いかで data と layout を判定する。normalizeTable は列名の補完と重複回避を行い、行の不足を空文字で埋め、数値セルは normalizeCell で正規化する。元の値は raw に保持する",
  "引数": "なし（この注釈はモジュール全体の説明）",
  "戻り値": "なし（この注釈はモジュール全体の説明）",
  "補足": "外部ライブラリを使わず、通信・ファイル書込は行わない。数値の解釈は components/numeric-normalizer に委ねる"
}
*/

import { normalizeCell } from "../numeric-normalizer/numeric-normalizer.mjs";

// 年を含む日付らしい表記（区切りは - / . 年月日、任意で時刻）
const DATE_RE = /^\d{4}(?:[-/.]\d{1,2}(?:[-/.]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?)?|年\d{1,2}月(?:\d{1,2}日)?)$/;

// 短い文字列とみなす1セルあたりの最大文字数（判定の理由を分けるためだけに使う）
const SHORT_TEXT_MAX = 20;

// 全角数字を半角へ寄せる対応（日付判定の前処理にだけ使う）
const FULLWIDTH_DIGITS = /[０-９]/g;

/*
{
  "責務": "セル文字列の種類（空・数値・日付・文字列）を判定する",
  "処理": "null/undefined・空白のみ・欠損表記（numeric-normalizer の missing）は blank とする。normalizeCell で数値と判定できれば number、全角を半角へ寄せた後に日付表記へ一致すれば date、それ以外は text とする",
  "引数": "cell: セルの値（文字列を想定）",
  "戻り値": "'blank'|'number'|'date'|'text'"
}
*/
function cellKind(cell) {
  // 文字列以外（null や undefined を含む）は空として扱う
  if (typeof cell !== "string" || cell.trim() === "") {
    return "blank";
  }
  const r = normalizeCell(cell);
  // 欠損表記（- や N/A など）は空と同じく判定から外す
  if (r.ok && r.missing) {
    return "blank";
  }
  if (r.ok && r.value !== null) {
    return "number";
  }
  // 日付判定用に全角数字を半角へ寄せる
  const halfwidth = cell.trim().replace(FULLWIDTH_DIGITS, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (DATE_RE.test(halfwidth)) {
    return "date";
  }
  return "text";
}

/*
{
  "責務": "行の中から空でないセルの種類を集計する",
  "処理": "行の各セルを cellKind で判定し、空でないセルの総数と、数値または日付のセル数を数える",
  "引数": "row: 文字列の配列（1行分）",
  "戻り値": "{ filled: number, typed: number, textLength: number }（filled は空でないセル数、typed は数値・日付のセル数、textLength は文字列セルの文字数合計）"
}
*/
function summarizeRow(row) {
  let filled = 0;
  let typed = 0;
  let textLength = 0;
  for (const cell of row) {
    const kind = cellKind(cell);
    if (kind === "blank") {
      continue;
    }
    filled += 1;
    if (kind === "number" || kind === "date") {
      typed += 1;
    } else {
      textLength += String(cell).trim().length;
    }
  }
  return { filled, typed, textLength };
}

/*
{
  "責務": "表全体が空でないか、列数が2以上かを確かめる",
  "処理": "rows が配列でなければ不正入力とし、行が無い・全セル空の場合は no_content、最大列数が1以下の場合は single_column とする",
  "引数": "rows: 文字列の二次元配列",
  "戻り値": "null（内容がある場合）または { kind: 'empty', reason: string }"
}
*/
function checkEmpty(rows) {
  if (!Array.isArray(rows)) {
    return { kind: "empty", reason: "invalid_input" };
  }
  const width = rows.reduce((max, row) => (Array.isArray(row) ? Math.max(max, row.length) : max), 0);
  const hasContent = rows.some((row) => Array.isArray(row) && row.some((cell) => cellKind(cell) !== "blank"));
  if (rows.length === 0 || !hasContent) {
    return { kind: "empty", reason: "no_content" };
  }
  if (width <= 1) {
    return { kind: "empty", reason: "single_column" };
  }
  return null;
}

/*
{
  "責務": "取得済みの表を data・layout・empty のいずれかに分類する",
  "処理": "空・1列・全セル空は empty とする。先頭行をヘッダとみなし、残りの空でない行のうち、空でないセルの過半数が数値・日付である行を数値的な行とする。数値的な行が本文行の過半数なら data、そうでなければ layout とする。本文行が無い場合も layout とする",
  "引数": "rows: 文字列の二次元配列（先頭行をヘッダとみなす）",
  "戻り値": "{ kind: 'layout'|'data'|'empty', reason: string }。reason は data なら 'numeric_rows'、layout なら 'no_data_rows'・'short_text'・'long_text'、empty なら 'invalid_input'・'no_content'・'single_column' のいずれか"
}
*/
export function classifyTable(rows) {
  const emptyResult = checkEmpty(rows);
  if (emptyResult !== null) {
    return emptyResult;
  }

  // 本文行のうち、内容のある行だけを対象にする
  const body = rows
    .slice(1)
    .filter((row) => Array.isArray(row) && row.some((cell) => cellKind(cell) !== "blank"));
  if (body.length === 0) {
    return { kind: "layout", reason: "no_data_rows" };
  }

  let typedRows = 0;
  let textTotal = 0;
  let textCount = 0;
  for (const row of body) {
    const s = summarizeRow(row);
    // 空でないセルの過半数が数値・日付なら、その行は数値的とみなす
    if (s.typed * 2 >= s.filled) {
      typedRows += 1;
    }
    textTotal += s.textLength;
    textCount += s.filled - s.typed;
  }

  if (typedRows * 2 > body.length) {
    return { kind: "data", reason: "numeric_rows" };
  }
  // 数値的な行が過半数でない場合は、文字列の長さで理由だけを分ける
  const averageLength = textCount === 0 ? 0 : textTotal / textCount;
  return {
    kind: "layout",
    reason: averageLength <= SHORT_TEXT_MAX ? "short_text" : "long_text"
  };
}

/*
{
  "責務": "列数を揃え、列名の補完と重複回避を行ったヘッダを作る",
  "処理": "ヘッダ行の各セルを trim して列名とする。空の列名は column_N（N は1始まりの列番号）にする。同じ列名の2回目以降には _2, _3 を付与し、既に使われている名前とは衝突しないよう番号を選ぶ",
  "引数": "headerRow: ヘッダ行の文字列配列, width: 全行を通した列数",
  "戻り値": "string[]: 長さ width の一意な列名の配列"
}
*/
function buildHeader(headerRow, width) {
  const bases = [];
  for (let i = 0; i < width; i += 1) {
    const raw = typeof headerRow[i] === "string" ? headerRow[i].trim() : "";
    bases.push(raw === "" ? `column_${i + 1}` : raw);
  }

  // 1回目に現れた列名は先に確保し、後続の補完名がそれと衝突しないようにする
  const used = new Set();
  const seen = new Set();
  const names = new Array(width);
  for (let i = 0; i < width; i += 1) {
    if (!seen.has(bases[i])) {
      seen.add(bases[i]);
      used.add(bases[i]);
      names[i] = bases[i];
    }
  }
  // 重複した列名に _2 以降の番号を付ける
  for (let i = 0; i < width; i += 1) {
    if (names[i] !== undefined) {
      continue;
    }
    let k = 2;
    while (used.has(`${bases[i]}_${k}`)) {
      k += 1;
    }
    names[i] = `${bases[i]}_${k}`;
    used.add(names[i]);
  }
  return names;
}

/*
{
  "責務": "1セルを raw と正規化後の value のペアへ変換する",
  "処理": "normalizeCell で解釈する。欠損表記や空は value を null とし、数値として解釈できたものは数値を入れる。それ以外は前後の空白を除いた文字列を value とする。raw は元の値のまま保持する",
  "引数": "cell: セルの値（文字列を想定）",
  "戻り値": "{ raw: 元の値, value: number|string|null }"
}
*/
function normalizeValue(cell) {
  if (typeof cell !== "string") {
    return { raw: cell, value: cell ?? null };
  }
  const r = normalizeCell(cell);
  if (r.ok && r.missing) {
    return { raw: cell, value: null };
  }
  if (r.ok && r.value !== null) {
    return { raw: cell, value: r.value };
  }
  return { raw: cell, value: cell.trim() };
}

/*
{
  "責務": "表の行配列を、列名をキーとするレコード配列へ正規化する",
  "処理": "rows の妥当性（配列であること、headerRow が範囲内であること）を確認する。全行の最大列数を列数とし、列名を buildHeader で作る。ヘッダ行より下の各行を列数まで空文字で埋め、各セルを normalizeValue で {raw, value} にしてレコードとする。通信・ファイル書込は行わない",
  "引数": "rows: 文字列の二次元配列, options: { headerRow?: ヘッダ行の0始まりの番号（省略時は 0）}",
  "戻り値": "成功時 { ok: true, header: string[], records: Array<Record<string, {raw, value}>> }。失敗時 { ok: false, reason: 'invalid_rows'|'invalid_header_row'|'empty' }"
}
*/
export function normalizeTable(rows, options = {}) {
  if (!Array.isArray(rows) || !rows.every((row) => Array.isArray(row))) {
    return { ok: false, reason: "invalid_rows" };
  }
  const opts = options !== null && typeof options === "object" ? options : {};
  const headerRow = opts.headerRow === undefined ? 0 : opts.headerRow;
  if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow >= rows.length) {
    return { ok: false, reason: "invalid_header_row" };
  }

  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (width === 0) {
    return { ok: false, reason: "empty" };
  }

  const header = buildHeader(rows[headerRow], width);
  const records = [];
  rows.forEach((row, index) => {
    // ヘッダ行より上の行（表題などの前置き）はレコードにしない
    if (index <= headerRow) {
      return;
    }
    // 行が短い場合は空文字で列数まで埋める
    const record = {};
    for (let i = 0; i < width; i += 1) {
      const cell = i < row.length ? row[i] : "";
      record[header[i]] = normalizeValue(cell);
    }
    records.push(record);
  });

  return { ok: true, header, records };
}
