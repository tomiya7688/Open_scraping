/*
{
  "責務": "品質レポートの精度・網羅度・過剰率・来歴整合率を、正解項目と出力レコードから純粋に計算する",
  "処理": "対応付けキーの値が正解と出力で1組だけ一致する項目を一致とみなし、一致した組のフィールドで精度を、全正解のフィールドで再現率を、精度と再現率の調和平均で F1 を計算する。網羅度・過剰率・来歴整合率は件数の比として計算する。分母が0の指標は value を null にし、reason に理由を入れる",
  "引数": "inputs: { gold: [{ id, fields }], output: [{ id, fields }], key: 対応付けキーのフィールド名（省略時 name）, provenance_issues: [{ record_id, code }]（省略時 []） }",
  "戻り値": "{ coverage, extra_rate, field_metrics: { precision, recall, f1 }, provenance: { ok_rate, records, ok_records, issue_counts } }。各指標は { value, reason } 形式",
  "エラー": "入力が仕様に合わない場合は { ok: false, reason: \"invalid_input\" } を返す。例外は投げない",
  "補足": "外部通信とファイル書込は行わない。値の比較は trim と連続空白の1文字化の後の完全一致で行う"
}
*/

// 対応付けキーの既定のフィールド名
const DEFAULT_KEY = "name";

// 不正入力を表す戻り値（部品の reason と同じ文字列）
const INVALID_INPUT = { ok: false, reason: "invalid_input" };

/*
{
  "責務": "値が JSON の基本型（文字列・数値・真偽・null）かを判定する",
  "処理": "基本型のいずれかなら true を返す。配列・オブジェクトは false",
  "引数": { "v": "判定する値" },
  "戻り値": "基本型なら true、それ以外は false"
}
*/
function isScalar(v) {
  return v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

/*
{
  "責務": "値が通常のオブジェクト（配列と null を除く）かを判定する",
  "処理": "typeof が object で null でも配列でもなければ true を返す",
  "引数": { "v": "判定する値" },
  "戻り値": "通常のオブジェクトなら true、それ以外は false"
}
*/
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/*
{
  "責務": "フィールド値を比較用の文字列にする",
  "処理": [
    "null と undefined は空文字にする（空文字は値が無いことを表す）",
    "それ以外は String にしてから trim し、連続空白を1文字にする"
  ],
  "引数": { "v": "JSON の基本型の値" },
  "戻り値": "比較用の文字列"
}
*/
function normalizeValue(v) {
  if (v === null || v === undefined) return "";
  return String(v).trim().replace(/\s+/g, " ");
}

/*
{
  "責務": "フィールド表からフィールド名の値を安全に取り出す",
  "処理": "自身のプロパティとして存在する場合だけ値を返す。存在しない場合や __proto__ などの継承プロパティは null とみなす",
  "引数": {
    "fields": "フィールド名と値のオブジェクト",
    "name": "取り出すフィールド名"
  },
  "戻り値": "値。無ければ null"
}
*/
function getField(fields, name) {
  return Object.prototype.hasOwnProperty.call(fields, name) ? fields[name] : null;
}

/*
{
  "責務": "項目の対応付けキーの比較用の値を得る",
  "処理": "項目の fields から key のフィールドを取り出し、normalizeValue で比較用の文字列にする",
  "引数": {
    "item": "{ id, fields } の項目（検証済み）",
    "key": "対応付けキーのフィールド名"
  },
  "戻り値": "比較用の文字列。値が無ければ空文字"
}
*/
function keyValue(item, key) {
  return normalizeValue(getField(item.fields, key));
}

/*
{
  "責務": "項目の一覧を検証し、不正な項目が1つでもあるか判定する",
  "処理": [
    "配列でなければ不正とする",
    "各項目が { id: 空でない文字列, fields: オブジェクト } であることを確かめる",
    "fields の値はすべて基本型であることを確かめる",
    "id が重複していれば不正とする"
  ],
  "引数": { "list": "正解項目または出力レコードの配列" },
  "戻り値": "すべて正しければ true、1つでも不正なら false"
}
*/
function isValidItems(list) {
  if (!Array.isArray(list)) return false;
  const ids = new Set();
  for (const item of list) {
    if (!isPlainObject(item) || typeof item.id !== "string" || item.id === "") return false;
    // 来歴の結びつけに使うため、id の重複は不正とする
    if (ids.has(item.id)) return false;
    ids.add(item.id);
    if (!isPlainObject(item.fields)) return false;
    for (const v of Object.values(item.fields)) {
      if (!isScalar(v)) return false;
    }
  }
  return true;
}

/*
{
  "責務": "来歴の問題の一覧を検証する",
  "処理": "配列であること、各要素が record_id と code の空でない文字列を持つことを確かめる",
  "引数": { "list": "[{ record_id, code }] の配列" },
  "戻り値": "すべて正しければ true、それ以外は false"
}
*/
function isValidIssues(list) {
  if (!Array.isArray(list)) return false;
  return list.every(
    (issue) =>
      isPlainObject(issue) &&
      typeof issue.record_id === "string" &&
      issue.record_id !== "" &&
      typeof issue.code === "string" &&
      issue.code !== ""
  );
}

/*
{
  "責務": "分子と分母から比の指標を作る",
  "処理": "分母が0なら value を null にして reason に理由を入れる。それ以外は分子÷分母を返す",
  "引数": {
    "numerator": "分子",
    "denominator": "分母",
    "reason": "分母が0のときの理由の文字列"
  },
  "戻り値": "{ value, reason }"
}
*/
function ratio(numerator, denominator, reason) {
  if (denominator === 0) return { value: null, reason };
  return { value: numerator / denominator, reason: null };
}

/*
{
  "責務": "精度と再現率の調和平均として F1 を作る",
  "処理": [
    "どちらかの value が null なら F1 も null にする",
    "精度と再現率の和が0なら null にする（分母が0のため）",
    "それ以外は 2PR / (P + R) を返す"
  ],
  "引数": {
    "precision": "{ value, reason } 形式の精度",
    "recall": "{ value, reason } 形式の再現率"
  },
  "戻り値": "{ value, reason } 形式の F1"
}
*/
function harmonicMean(precision, recall) {
  if (precision.value === null || recall.value === null) {
    return { value: null, reason: "precision_or_recall_unavailable" };
  }
  const sum = precision.value + recall.value;
  if (sum === 0) return { value: null, reason: "precision_and_recall_zero" };
  return { value: (2 * precision.value * recall.value) / sum, reason: null };
}

/*
{
  "責務": "1組の項目について、フィールドごとの TP・FP・FN を数える",
  "処理": [
    "両方のフィールド名の和集合を走査する",
    "正解と抽出の両方に値があり一致すれば TP",
    "正解に値があり一致しなければ FN（抽出の欠落と誤値を含む）",
    "抽出に値があり一致しなければ FP（余分な値と誤値を含む）"
  ],
  "引数": {
    "expected": "正解のフィールド表",
    "actual": "抽出のフィールド表（欠落の場合は空オブジェクト）"
  },
  "戻り値": "{ tp, fp, fn }（件数）"
}
*/
function countFields(expected, actual) {
  const counts = { tp: 0, fp: 0, fn: 0 };
  const names = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const name of names) {
    const exp = normalizeValue(getField(expected, name));
    const act = normalizeValue(getField(actual, name));
    const expPresent = exp !== "";
    const actPresent = act !== "";
    if (expPresent && actPresent && exp === act) {
      counts.tp += 1;
      continue;
    }
    if (expPresent) counts.fn += 1;
    if (actPresent) counts.fp += 1;
  }
  return counts;
}

/*
{
  "責務": "対応付けキーの値ごとの件数を数える",
  "処理": "各項目の比較用のキーの値を数える。空の値は数えない",
  "引数": {
    "items": "検証済みの項目の配列",
    "key": "対応付けキーのフィールド名"
  },
  "戻り値": "キーの値 → 件数の Map"
}
*/
function countByKey(items, key) {
  const counts = new Map();
  for (const item of items) {
    const kv = keyValue(item, key);
    if (kv === "") continue;
    counts.set(kv, (counts.get(kv) ?? 0) + 1);
  }
  return counts;
}

/*
{
  "責務": "正解項目と出力レコードを対応付けキーで一致させる",
  "処理": [
    "キーの値が正解と出力の両方で1件ずつだけある組を一致とする",
    "重複したキーの値は一致させない（対応が一意に決まらないため）",
    "一致しなかった正解項目の一覧を作る"
  ],
  "引数": {
    "gold": "検証済みの正解項目の配列",
    "output": "検証済みの出力レコードの配列",
    "key": "対応付けキーのフィールド名"
  },
  "戻り値": "{ pairs: [{ gold, out }], unmatchedGold: [正解項目] }"
}
*/
function matchItems(gold, output, key) {
  const goldCounts = countByKey(gold, key);
  const outCounts = countByKey(output, key);
  // 出力をキーの値で引けるようにする（件数が1のものだけ使う）
  const outByKey = new Map();
  for (const o of output) {
    const kv = keyValue(o, key);
    if (kv !== "") outByKey.set(kv, o);
  }
  const pairs = [];
  const matchedGoldIds = new Set();
  for (const g of gold) {
    const kv = keyValue(g, key);
    if (kv === "") continue;
    if (goldCounts.get(kv) !== 1 || outCounts.get(kv) !== 1) continue;
    pairs.push({ gold: g, out: outByKey.get(kv) });
    matchedGoldIds.add(g.id);
  }
  const unmatchedGold = gold.filter((g) => !matchedGoldIds.has(g.id));
  return { pairs, unmatchedGold };
}

/*
{
  "責務": "品質レポートの指標（網羅度・過剰率・精度・再現率・F1・来歴整合率）を計算する",
  "処理": [
    "inputs と各項目の形を検証し、不正なら invalid_input を返す",
    "対応付けキーで一致した組を求める",
    "一致した組のフィールドから精度の TP と FP を数える",
    "全正解のフィールドから再現率の FN を数える（一致しなかった正解は抽出値を空として数える）",
    "網羅度は M / G、過剰率は (O − M) / O、来歴整合率は問題の無いレコード数 / O とする",
    "F1 は精度と再現率の調和平均とする",
    "来歴問題の件数をコードごとに数える"
  ],
  "引数": {
    "inputs": "{ gold, output, key（省略可）, provenance_issues（省略可） }"
  },
  "戻り値": "{ coverage, extra_rate, field_metrics, provenance }。不正入力は { ok: false, reason: \"invalid_input\" }",
  "エラー": "不正入力は invalid_input を返す。例外は投げない",
  "補足": "M は一致した組の数、G は正解項目数、O は出力レコード数。分母が0の指標は value を null にする"
}
*/
export function computeFieldAccuracyMetrics(inputs) {
  if (!isPlainObject(inputs)) return INVALID_INPUT;
  const key = inputs.key === undefined ? DEFAULT_KEY : inputs.key;
  const issues = inputs.provenance_issues === undefined ? [] : inputs.provenance_issues;
  if (typeof key !== "string" || key === "") return INVALID_INPUT;
  if (!isValidItems(inputs.gold) || !isValidItems(inputs.output) || !isValidIssues(issues)) {
    return INVALID_INPUT;
  }
  const gold = inputs.gold;
  const output = inputs.output;

  const { pairs, unmatchedGold } = matchItems(gold, output, key);
  const M = pairs.length;
  const G = gold.length;
  const O = output.length;

  // 一致した組だけの TP・FP（精度に使う）
  let matched = { tp: 0, fp: 0, fn: 0 };
  for (const p of pairs) {
    const c = countFields(p.gold.fields, p.out.fields);
    matched = { tp: matched.tp + c.tp, fp: matched.fp + c.fp, fn: matched.fn + c.fn };
  }
  // 一致しなかった正解は、抽出値を空として数える（全部 FN）
  let unmatchedFn = 0;
  for (const g of unmatchedGold) {
    unmatchedFn += countFields(g.fields, {}).fn;
  }

  const precision = ratio(matched.tp, matched.tp + matched.fp, "no_predicted_values");
  const recall = ratio(matched.tp, matched.tp + matched.fn + unmatchedFn, "no_gold_values");
  const f1 = harmonicMean(precision, recall);

  // 来歴問題のあるレコードの id を集め、問題の無い出力レコードを数える
  const badRecordIds = new Set(issues.map((issue) => issue.record_id));
  const okRecords = output.filter((o) => !badRecordIds.has(o.id)).length;
  // コードごとの件数（Object.fromEntries はキー名 __proto__ も自身のプロパティにする）
  const codeCounts = new Map();
  for (const issue of issues) {
    codeCounts.set(issue.code, (codeCounts.get(issue.code) ?? 0) + 1);
  }

  return {
    coverage: { value: ratio(M, G, "empty_gold").value, matched: M, gold: G, reason: G === 0 ? "empty_gold" : null },
    extra_rate: {
      ...ratio(O - M, O, "no_output"),
      extra: O - M,
      output: O
    },
    field_metrics: { precision, recall, f1 },
    provenance: {
      ok_rate: ratio(okRecords, O, "no_records"),
      records: O,
      ok_records: okRecords,
      issue_counts: Object.fromEntries(codeCounts)
    }
  };
}

// 実行の総合状態として許される status の値
const RUN_STATUSES = ["ok", "partial", "failed"];

/*
{
  "責務": "実行の status が許される3つの値のいずれかかを判定する",
  "処理": "文字列であり、RUN_STATUSES に含まれるかを確かめる",
  "引数": { "status": "判定する値" },
  "戻り値": "許される値なら true、それ以外は false"
}
*/
function isRunStatus(status) {
  return typeof status === "string" && RUN_STATUSES.includes(status);
}

/*
{
  "責務": "出典の不整合の件数が0以上の整数かを判定する",
  "処理": "Number.isInteger で整数かを確かめ、0以上なら true を返す",
  "引数": { "count": "判定する件数" },
  "戻り値": "0以上の整数なら true、それ以外は false"
}
*/
function isIssueCount(count) {
  return Number.isInteger(count) && count >= 0;
}

/*
{
  "責務": "精度指標の戻り値から精度の値を読めるかを判定する",
  "処理": "metrics が通常のオブジェクトで、field_metrics.precision が { value } を持ち、value が null か数値なら true を返す。invalid_input の戻り値は false になる",
  "引数": { "metrics": "computeFieldAccuracyMetrics の戻り値" },
  "戻り値": "精度の値を読めれば true、それ以外は false"
}
*/
function hasPrecision(metrics) {
  if (!isPlainObject(metrics) || !isPlainObject(metrics.field_metrics)) return false;
  const p = metrics.field_metrics.precision;
  return isPlainObject(p) && (p.value === null || typeof p.value === "number");
}

/*
{
  "責務": "実行の状態（status）・出典の不整合の件数・精度指標から、総合状態（ok・partial・failed）を1つ決める",
  "処理": [
    "inputs と各項目の形を検証し、不正なら invalid_input を返す",
    "status が省略された場合は ok として扱う",
    "判定の根拠を集める（status が failed または partial、出典の不整合が1件以上、精度の値が null）",
    "status が failed なら failed とする",
    "根拠が1つでもあれば partial とする",
    "根拠が無ければ ok とする"
  ],
  "引数": {
    "inputs": "{ status（省略可。ok・partial・failed のいずれか）, provenance_issues（省略可。出典の不整合の件数。0以上の整数、省略時 0）, metrics（必須。computeFieldAccuracyMetrics の戻り値）}"
  },
  "戻り値": "{ ok: true, state（ok・partial・failed のいずれか）, reasons（判定の根拠の文字列の配列）}。不正入力は { ok: false, reason: \"invalid_input\" }",
  "エラー": "status が3つの値以外、件数が0以上の整数でない、metrics が精度指標を持たない場合は invalid_input を返す。例外は投げない",
  "補足": "精度指標は field_metrics.precision の値を使い、分母0で value が null の場合は partial とする。外部通信とファイル書込は行わない"
}
*/
export function summarizeRun(inputs) {
  if (!isPlainObject(inputs)) return INVALID_INPUT;
  const status = inputs.status === undefined ? "ok" : inputs.status;
  const issueCount = inputs.provenance_issues === undefined ? 0 : inputs.provenance_issues;
  if (!isRunStatus(status) || !isIssueCount(issueCount) || !hasPrecision(inputs.metrics)) {
    return INVALID_INPUT;
  }

  // 判定の根拠を集める（failed は最優先で state を決めるため、根拠にも残す）
  const reasons = [];
  if (status === "failed") reasons.push("status_failed");
  if (status === "partial") reasons.push("status_partial");
  if (issueCount > 0) reasons.push("provenance_issues");
  if (inputs.metrics.field_metrics.precision.value === null) reasons.push("precision_unavailable");

  // failed を最優先し、根拠が残れば partial、無ければ ok にする
  let state = "ok";
  if (status === "failed") {
    state = "failed";
  } else if (reasons.length > 0) {
    state = "partial";
  }
  return { ok: true, state, reasons };
}
