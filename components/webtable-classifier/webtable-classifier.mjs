/*
{
  "責務": "HTML の表が「データ表」か「レイアウト用の表」かを、セル文字列の二次元配列と表の付随情報から判定する",
  "処理": "行列の大きさ・列ごとの型の一貫性・ヘッダの有無・入れ子の表・キャプション・空セル比率から、0〜1 の点数を計算して kind を決める。HTML の解析や外部ライブラリは使わない",
  "引数": "input: { rows: string[][], hasTh?: boolean, hasCaption?: boolean, nestedTableCount?: number }",
  "戻り値": "成功時は { ok: true, kind: data | layout | unknown, confidence: 0〜1, reasons: string[] }。入力が不正な時は { ok: false, reason: invalid_input }"
}
*/

// 最低限必要な行数と列数（これ未満はレイアウト寄り）
const MIN_ROWS = 2;
const MIN_COLS = 2;
// 列の型がこの割合以上そろっていれば「一貫した列」とみなす
const CONSISTENCY_MIN = 0.7;
// 空セル比率がこの値を超えたらレイアウト寄りとみなす
const EMPTY_RATIO_MAX = 0.6;
// 点数がこの値以上ならデータ表、以下ならレイアウト表、その間は unknown
const DATA_THRESHOLD = 0.6;
const LAYOUT_THRESHOLD = 0.4;

// 数値とみなす書式（桁区切り・符号・小数・末尾の % を許す）
const NUMBER_RE = /^[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/;
// 日付とみなす書式（2024-01-02 / 2024/1/2 / 2024年1月2日 など）
const DATE_RE = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{4}年\d{1,2}月(\d{1,2}日)?)$/;

/*
{
  "責務": "セルの値を比較しやすい文字列に正規化する",
  "処理": "null と undefined は空文字にし、それ以外は文字列化して前後の空白を除く",
  "引数": "value: セルの値（任意の型）",
  "戻り値": "正規化した文字列"
}
*/
function normalizeCell(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

/*
{
  "責務": "1つのセルの型（空・数値・日付・文字）を判定する",
  "処理": "空文字なら empty、数値の書式なら numeric、日付の書式なら date、それ以外は text とする",
  "引数": "cell: 正規化済みのセル文字列",
  "戻り値": "empty / numeric / date / text のいずれか"
}
*/
function cellType(cell) {
  if (cell === "") return "empty";
  if (NUMBER_RE.test(cell)) return "numeric";
  if (DATE_RE.test(cell)) return "date";
  return "text";
}

/*
{
  "責務": "1つの列について、型が一貫しているかを判定する",
  "処理": "空でないセルの型を数え、最も多い型の割合が CONSISTENCY_MIN 以上なら一貫とみなす。空でないセルが無い列は一貫としない",
  "引数": "cells: 列内のセル文字列の配列（空セルを含んでよい）",
  "戻り値": "{ consistent: boolean, type: 最も多い型（空のみなら null） }"
}
*/
function analyzeColumn(cells) {
  const counts = new Map();
  for (const cell of cells) {
    const type = cellType(cell);
    if (type === "empty") continue;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  let total = 0;
  let dominantType = null;
  let dominantCount = 0;
  for (const [type, count] of counts) {
    total += count;
    if (count > dominantCount) {
      dominantType = type;
      dominantCount = count;
    }
  }
  if (total === 0) return { consistent: false, type: null };
  return {
    consistent: dominantCount / total >= CONSISTENCY_MIN,
    type: dominantType
  };
}

/*
{
  "責務": "判定の結果を共通の形で作る",
  "処理": "kind・confidence・reasons を持つ成功結果オブジェクトを返す。confidence は小数第2位で丸める",
  "引数": "kind: data / layout / unknown、confidence: 0〜1 の数値、reasons: 理由文字列の配列",
  "戻り値": "{ ok: true, kind, confidence, reasons }"
}
*/
function makeResult(kind, confidence, reasons) {
  return {
    ok: true,
    kind,
    confidence: Math.round(Math.min(1, Math.max(0, confidence)) * 100) / 100,
    reasons
  };
}

/*
{
  "責務": "入力が判定可能な形かを確かめる",
  "処理": "input がオブジェクトで、rows が配列、かつ各行の要素がすべて配列なら有効とする",
  "引数": "input: 呼び出し側から渡された値（任意の型）",
  "戻り値": "有効なら true、それ以外は false"
}
*/
function isValidInput(input) {
  if (input === null || typeof input !== "object") return false;
  if (!Array.isArray(input.rows)) return false;
  return input.rows.every((row) => Array.isArray(row));
}

/*
{
  "責務": "HTML の表がデータ表かレイアウト用の表かを判定する",
  "処理": "1. 入力を検証し、不正なら invalid_input を返す。2. 空の表は unknown とする。3. 2行2列未満は layout とする。4. 列の型の一貫性・ヘッダ・キャプション・入れ子の表・空セル比率から点数を計算し、閾値で kind を決める。点数は 0〜1 に収める",
  "引数": "input: { rows: string[][]（セルの文字列の二次元配列）, hasTh?: boolean（<th> を含むか）, hasCaption?: boolean（キャプションがあるか）, nestedTableCount?: number（入れ子の表の数）}",
  "戻り値": "成功時は { ok: true, kind: data | layout | unknown, confidence: 0〜1, reasons: string[] }。入力が不正なら { ok: false, reason: invalid_input }",
  "エラー": "例外は投げない。不正な入力は ok: false で返す",
  "補足": "点数は 0.3 を基準に、一貫した列（最大 +0.4）・ヘッダ（+0.2）・キャプション（+0.2）を加え、入れ子の表（-0.5）・空セル比率の超過（-0.4）を引く。点数が 0.6 以上なら data、0.4 以下なら layout（confidence は 1 - 点数）、その間は unknown（confidence は 0）"
}
*/
export function classifyWebtable(input) {
  if (!isValidInput(input)) {
    return { ok: false, reason: "invalid_input" };
  }

  const hasTh = input.hasTh === true;
  const hasCaption = input.hasCaption === true;
  const nestedTableCount =
    typeof input.nestedTableCount === "number" &&
    Number.isFinite(input.nestedTableCount) &&
    input.nestedTableCount > 0
      ? input.nestedTableCount
      : 0;

  // 正規化したセルで行列を作り、短い行は空セルで埋める
  const rawRows = input.rows.map((row) => row.map(normalizeCell));
  const rowCount = rawRows.length;
  const colCount = rawRows.reduce((max, row) => Math.max(max, row.length), 0);

  if (rowCount === 0 || colCount === 0) {
    return makeResult("unknown", 0, ["empty_table"]);
  }

  const grid = rawRows.map((row) =>
    Array.from({ length: colCount }, (_, c) => row[c] ?? "")
  );

  // 空セル比率の計算
  const totalCells = rowCount * colCount;
  let emptyCells = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (cell === "") emptyCells += 1;
    }
  }
  if (emptyCells === totalCells) {
    return makeResult("unknown", 0, ["empty_table"]);
  }
  const emptyRatio = emptyCells / totalCells;

  // 最低限の大きさに満たない表はレイアウト寄り
  if (rowCount < MIN_ROWS || colCount < MIN_COLS) {
    return makeResult("layout", 0.7, ["below_min_size"]);
  }

  // 列ごとの型の一貫性
  let consistentColumns = 0;
  for (let c = 0; c < colCount; c += 1) {
    const column = grid.map((row) => row[c]);
    if (analyzeColumn(column).consistent) consistentColumns += 1;
  }
  const consistencyRatio = consistentColumns / colCount;

  // ヘッダの有無。<th> があるか、1行目のセルがすべて文字（空でなく数値・日付でない）
  const firstRowIsText = grid[0].every((cell) => cellType(cell) === "text");
  const hasHeader = hasTh || firstRowIsText;

  // 点数の計算（0〜1 に収める）
  let score = 0.3 + 0.4 * consistencyRatio;
  const reasons = [];
  reasons.push(`consistent_columns:${consistentColumns}/${colCount}`);

  if (hasHeader) {
    score += 0.2;
    reasons.push(hasTh ? "th_present" : "header_row");
  }
  if (hasCaption) {
    score += 0.2;
    reasons.push("caption_present");
  }
  if (nestedTableCount > 0) {
    score -= 0.5;
    reasons.push(`nested_tables:${nestedTableCount}`);
  }
  if (emptyRatio > EMPTY_RATIO_MAX) {
    score -= 0.4;
    reasons.push(`high_empty_ratio:${emptyRatio.toFixed(2)}`);
  }

  const p = Math.min(1, Math.max(0, score));

  if (p >= DATA_THRESHOLD) {
    return makeResult("data", p, reasons);
  }
  if (p <= LAYOUT_THRESHOLD) {
    return makeResult("layout", 1 - p, reasons);
  }
  return makeResult("unknown", 0, reasons);
}
