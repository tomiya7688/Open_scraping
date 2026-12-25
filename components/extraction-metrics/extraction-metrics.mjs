/*
{
  "責務": "Web抽出結果の正解フィールドとの一致度を、フィールド単位のprecision・recall・F1として算出する",
  "処理": "各ケースのexpectedとactualを走査し、フィールドごとにTP/FP/FNを数える。値は null/undefined を空文字とみなし、文字列化後に trim と連続空白の1文字化を行ってから完全一致で比較する。フィールド別・マクロ平均（フィールドの単純平均）・マイクロ平均（件数の合算）を返す。分母が0の指標は 0 とし、reason に理由を入れる",
  "引数": "cases: [{ id, expected: {field: value}, actual: {field: value} }]",
  "戻り値": "{ case_count, fields: {フィールド名: {tp, fp, fn, precision, recall, f1}}, macro: {precision, recall, f1}, micro: {tp, fp, fn, precision, recall, f1} }。各指標は { value, reason } 形式"
}
*/

/*
{
  "責務": "値を文字列にする（文字列化できない値でも例外を投げない）",
  "処理": "String(v) を試し、例外が出た場合（null プロトタイプのオブジェクトなど）は Object.prototype.toString の結果を使う。文字列化できる値の結果は従来どおり",
  "引数": "v: 任意の値（null/undefined 以外）",
  "戻り値": "文字列",
  "エラー": "例外は投げない"
}
*/
function safeString(v) {
  try {
    return String(v);
  } catch {
    // toString を持たない値は内部の型名を使う（従来の "[object Object]" と同じ形式）
    return Object.prototype.toString.call(v);
  }
}

/*
{
  "責務": "値を比較用の文字列に正規化する",
  "処理": "null/undefined は空文字とする。それ以外は safeString で文字列にし、trim と連続空白の1文字化を行う",
  "引数": "v: 任意の値",
  "戻り値": "trim・連続空白の1文字化を済ませた文字列。null/undefined は空文字",
  "エラー": "例外は投げない"
}
*/
function normalizeValue(v) {
  if (v === null || v === undefined) return "";
  return safeString(v).trim().replace(/\s+/g, " ");
}

/*
{
  "責務": "オブジェクトの自身のプロパティだけを読む",
  "処理": "hasOwnProperty で自身のキーか確認し、あればその値を、無ければ undefined を返す。継承されたプロパティ（__proto__ や constructor など）は読まない",
  "引数": "obj: オブジェクト, name: フィールド名の文字列",
  "戻り値": "自身のプロパティの値、無ければ undefined",
  "エラー": "例外は投げない"
}
*/
function getOwn(obj, name) {
  return Object.prototype.hasOwnProperty.call(obj, name) ? obj[name] : undefined;
}

// 分子と分母から指標値を作る内部関数
// 引数: numerator（分子）, denominator（分母）, name（指標名。理由文に使う）
// 戻り値: { value, reason }。分母が0なら value は 0 で reason に理由を入れる
function ratio(numerator, denominator, name) {
  if (denominator === 0) {
    return { value: 0, reason: `${name}: 分母が0のため0とした` };
  }
  return { value: numerator / denominator, reason: null };
}

// precision・recall・F1 を TP/FP/FN から作る内部関数
// 引数: tp, fp, fn（整数の件数）
// 戻り値: { precision, recall, f1 }（各指標は { value, reason } 形式）
function metricsFrom(tp, fp, fn) {
  const precision = ratio(tp, tp + fp, "precision");
  const recall = ratio(tp, tp + fn, "recall");
  // F1 = 2TP / (2TP + FP + FN)。分母0は 0 とする
  const f1 = ratio(2 * tp, 2 * tp + fp + fn, "f1");
  return { precision, recall, f1 };
}

/*
{
  "責務": "1つのケースのフィールドを比較し、フィールド別の集計表へ加算する",
  "処理": "expected と actual のキーの和集合を走査する。各値は自身のプロパティとして読み、正規化して比較する。一致すれば TP、正解のみあれば FN、抽出値のみあれば FP、両方あって不一致なら FN と FP を加算する",
  "引数": "counts: フィールド名→{tp,fp,fn} の表（破壊的に更新する）, expected: 正解オブジェクト, actual: 抽出結果オブジェクト",
  "戻り値": "なし",
  "副作用": "counts を更新する",
  "エラー": "例外は投げない",
  "補足": "フィールド名 __proto__ なども、自身のプロパティとして扱う"
}
*/
function accumulateCase(counts, expected, actual) {
  const names = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const name of names) {
    if (!counts.has(name)) counts.set(name, { tp: 0, fp: 0, fn: 0 });
    const c = counts.get(name);
    const exp = normalizeValue(getOwn(expected, name));
    const act = normalizeValue(getOwn(actual, name));
    const expPresent = exp !== "";
    const actPresent = act !== "";
    const matched = expPresent && actPresent && exp === act;
    // 正解があり一致した場合のみ TP
    if (matched) {
      c.tp += 1;
      continue;
    }
    // 正解があるのに一致しなければ FN（見逃し・誤値を含む）
    if (expPresent) c.fn += 1;
    // 抽出値があるのに一致しなければ FP（余計な値・誤値を含む）
    if (actPresent) c.fp += 1;
  }
}

/*
{
  "責務": "正解と抽出結果からフィールド単位の評価指標を計算する",
  "処理": "各ケースを accumulateCase で比較してフィールド別の TP/FP/FN を集計し、フィールドごとの指標、マクロ平均（フィールドの単純平均）、マイクロ平均（件数の合算）を求める",
  "引数": "cases: [{ id, expected: {field: value}, actual: {field: value} }] の配列。expected/actual が無い場合は空として扱う",
  "戻り値": "{ case_count, fields: {フィールド名: {tp, fp, fn, precision, recall, f1}}, macro: {precision, recall, f1}, micro: {tp, fp, fn, precision, recall, f1} }。各指標は { value, reason } 形式",
  "エラー": "cases が配列でない場合は TypeError を投げる。値の文字列化の失敗では例外を投げない",
  "補足": "fields のキーは自身のプロパティとして残る（__proto__ も含む）"
}
*/
export function scoreFields(cases) {
  if (!Array.isArray(cases)) {
    throw new TypeError("cases は配列である必要があります");
  }
  // フィールド名 → {tp, fp, fn}
  const counts = new Map();
  for (const c of cases) {
    const expected = c && typeof c.expected === "object" && c.expected !== null ? c.expected : {};
    const actual = c && typeof c.actual === "object" && c.actual !== null ? c.actual : {};
    accumulateCase(counts, expected, actual);
  }

  // 通常のオブジェクトのまま、フィールド名 __proto__ も自身のキーとして残す（代入だと __proto__ の setter が働くため defineProperty を使う）
  const fields = {};
  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;
  const perField = [];
  for (const [name, c] of counts) {
    totalTp += c.tp;
    totalFp += c.fp;
    totalFn += c.fn;
    const m = metricsFrom(c.tp, c.fp, c.fn);
    perField.push(m);
    // defineProperty で自身のプロパティとして追加する（__proto__ への代入では prototype が変わってしまうため）
    Object.defineProperty(fields, name, {
      value: { tp: c.tp, fp: c.fp, fn: c.fn, ...m },
      enumerable: true,
      writable: true,
      configurable: true
    });
  }

  // マクロ平均: フィールドごとの指標を単純平均する（フィールドが無ければ 0）
  const avg = (key) => {
    if (perField.length === 0) {
      return { value: 0, reason: "macro: 評価対象のフィールドが無いため0とした" };
    }
    const sum = perField.reduce((s, m) => s + m[key].value, 0);
    return { value: sum / perField.length, reason: null };
  };
  const macro = { precision: avg("precision"), recall: avg("recall"), f1: avg("f1") };

  // マイクロ平均: 全フィールドの TP/FP/FN を合算してから計算する
  const micro = { tp: totalTp, fp: totalFp, fn: totalFn, ...metricsFrom(totalTp, totalFp, totalFn) };

  return { case_count: cases.length, fields, macro, micro };
}
