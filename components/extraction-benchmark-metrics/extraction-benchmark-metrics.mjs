/*
{
  "責務": "複数ページ（ケース）の評価結果を、ベンチマーク全体の precision・recall・F1 に集計する（フィールド単位の評価は extraction-metrics が担当する）",
  "処理": "各ケースの precision・recall・f1 を検証し、0〜1 の有限な数値でないケースは excluded に理由付きで記録して除外する。残りのケースについて、件数、マクロ平均（単純平均）、マイクロ平均（tokens 加重平均。tokens が無い場合は件数ベースの単純平均）、最小・最大を求める",
  "引数": "cases: [{ case_id, precision, recall, f1, tokens? }]。tokens は任意で、指定する場合は 0 以上の有限な数値",
  "戻り値": "成功: { case_count, evaluated_count, failed_count, excluded, macro, micro, range, method }。失敗: { ok: false, reason }（NO_CASES: 配列が空, ALL_CASES_EXCLUDED: 全件除外, INVALID_INPUT: 配列でない）",
  "補足": [
    "除外は個別ケースの失敗であり、全体は失敗にしない。全件除外のときだけ失敗にする",
    "failed_count は除外したケース数（評価に使えなかった件数）",
    "method には micro の算出方法（tokens 加重か件数ベースの代用か）を文字列で入れる"
  ]
}
*/

// 評価指標の名前。検証と集計の両方で使う
const METRIC_NAMES = ["precision", "recall", "f1"];

/*
{
  "責務": { "checkRatio": "1 つの指標値が 0〜1 の有限な数値かを確かめる" },
  "処理": [
    "値が undefined または null なら missing を返す",
    "値が有限な数値でなければ not_number を返す",
    "0 未満または 1 より大きければ out_of_range を返す",
    "問題が無ければ null を返す"
  ],
  "引数": { "value": "検査する値（任意の型）" },
  "戻り値": { "problem": "問題の種類（missing / not_number / out_of_range）。問題が無ければ null" }
}
*/
function checkRatio(value) {
  if (value === undefined || value === null) return "missing";
  if (typeof value !== "number" || !Number.isFinite(value)) return "not_number";
  if (value < 0 || value > 1) return "out_of_range";
  return null;
}

/*
{
  "責務": { "checkTokens": "tokens が指定されている場合に、0 以上の有限な数値かを確かめる" },
  "処理": [
    "値が undefined または null なら指定無しとして null を返す",
    "有限な数値でなければ not_number を返す",
    "0 未満なら negative を返す",
    "問題が無ければ null を返す"
  ],
  "引数": { "value": "tokens の値（任意の型。未指定可）" },
  "戻り値": { "problem": "問題の種類（not_number / negative）。未指定または正常なら null" }
}
*/
function checkTokens(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return "not_number";
  if (value < 0) return "negative";
  return null;
}

/*
{
  "責務": { "validateCase": "1 ケースを検証し、使えるか除外理由があるかを返す" },
  "処理": [
    "ケースがオブジェクトでなければ除外理由 not_object にする",
    "case_id が文字列または数値でなければ除外理由 case_id:missing にする",
    "precision・recall・f1 を checkRatio で検査し、問題をフィールド名付きで集める",
    "tokens が指定されていれば checkTokens で検査する",
    "問題が 1 つでもあれば除外、無ければ使えるケースとして扱う"
  ],
  "引数": { "item": "cases の 1 要素", "index": "配列内の位置（case_id が無い時の表示用）" },
  "戻り値": {
    "ok": "true なら集計に使える",
    "entry": "使える場合は { caseId, precision, recall, f1, tokens }（tokens は未指定なら undefined）。除外の場合は { case_id, reason }"
  }
}
*/
function validateCase(item, index) {
  if (item === null || typeof item !== "object" || Array.isArray(item)) {
    return { ok: false, entry: { case_id: "index:" + index, reason: "not_object" } };
  }

  const hasId = (typeof item.case_id === "string" && item.case_id !== "") || typeof item.case_id === "number";
  if (!hasId) {
    return { ok: false, entry: { case_id: "index:" + index, reason: "case_id:missing" } };
  }
  const caseId = String(item.case_id);

  // 指標ごとの問題を「フィールド名:種類」の形で集める
  const problems = [];
  for (const name of METRIC_NAMES) {
    const problem = checkRatio(item[name]);
    if (problem !== null) problems.push(name + ":" + problem);
  }

  const tokensProblem = checkTokens(item.tokens);
  if (tokensProblem !== null) problems.push("tokens:" + tokensProblem);

  if (problems.length > 0) {
    return { ok: false, entry: { case_id: caseId, reason: problems.join(", ") } };
  }

  return {
    ok: true,
    entry: {
      caseId,
      precision: item.precision,
      recall: item.recall,
      f1: item.f1,
      tokens: item.tokens ?? undefined
    }
  };
}

/*
{
  "責務": { "mean": "数値の配列の単純平均を返す" },
  "処理": [ "合計を要素数で割る" ],
  "引数": { "values": "平均を取る数値の配列（空でないこと）" },
  "戻り値": { "value": "単純平均" },
  "補足": [ "呼び出し側が空配列を渡さないこと（空の場合は NaN になる）" ]
}
*/
function mean(values) {
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/*
{
  "責務": { "rangeOf": "数値の配列の最小と最大を返す" },
  "処理": [ "先頭要素を初期値にして全要素と比べ、最小と最大を決める" ],
  "引数": { "values": "数値の配列（空でないこと）" },
  "戻り値": { "range": "{ min, max }" }
}
*/
function rangeOf(values) {
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

/*
{
  "責務": { "microAverage": "指標ごとのマイクロ平均と、その算出方法の説明を返す" },
  "処理": [
    "全ケースに tokens があり、最大値が 0 より大きければ tokens で重み付けした平均を求める",
    "重みは tokens を最大値で割った値（0〜1）にして合計するため、極端に大きい tokens でも合計がオーバーフローせず、比率は tokens 加重平均と同じになる",
    "tokens が一部でも無い場合は件数ベースの単純平均で代用し、その旨を method に書く",
    "tokens の最大値が 0 の場合も件数ベースの単純平均で代用し、その旨を method に書く"
  ],
  "引数": { "entries": "使えるケースの配列（{ precision, recall, f1, tokens }）" },
  "戻り値": { "micro": "{ precision, recall, f1 } の数値", "method": "算出方法の説明文字列" }
}
*/
function microAverage(entries) {
  const allHaveTokens = entries.every((e) => e.tokens !== undefined);
  // tokens を最大値で割った重み（0〜1）を使い、合計のオーバーフローを防ぐ。比率は元の tokens 加重平均と同じ
  const maxTokens = allHaveTokens ? entries.reduce((max, e) => Math.max(max, e.tokens), 0) : 0;

  if (allHaveTokens && maxTokens > 0) {
    const weights = entries.map((e) => e.tokens / maxTokens);
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    const micro = {};
    for (const name of METRIC_NAMES) {
      let weighted = 0;
      entries.forEach((e, i) => {
        weighted += e[name] * weights[i];
      });
      micro[name] = weighted / totalWeight;
    }
    return { micro, method: "micro: tokens 加重平均（各ケースの指標を tokens で重み付けして合算し、tokens 合計で割った値）" };
  }

  const micro = {};
  for (const name of METRIC_NAMES) micro[name] = mean(entries.map((e) => e[name]));
  const reason = allHaveTokens
    ? "tokens の合計が 0 のため"
    : "tokens が未指定のケースがあるため";
  return { micro, method: "micro: " + reason + "件数ベースの単純平均で代用" };
}

/*
{
  "責務": { "aggregateBenchmark": "複数ケースの評価結果を、ベンチマーク全体の件数・マクロ平均・マイクロ平均・最小最大に集計する" },
  "処理": [
    "cases が配列でなければ INVALID_INPUT を返す",
    "空配列なら NO_CASES を返す",
    "各ケースを validateCase で検証し、使えないものは excluded に理由付きで記録する",
    "使えるケースが 0 件なら ALL_CASES_EXCLUDED を返す",
    "使えるケースについて指標ごとの単純平均（マクロ）と最小・最大を求める",
    "microAverage でマイクロ平均と算出方法を求める",
    "件数・集計・excluded を 1 つの summary にまとめて返す"
  ],
  "引数": { "cases": "[{ case_id, precision, recall, f1, tokens? }] の配列" },
  "戻り値": {
    "成功": "{ case_count, evaluated_count, failed_count, excluded, macro, micro, range, method }",
    "失敗": "{ ok: false, reason }"
  },
  "エラー": {
    "INVALID_INPUT": "cases が配列でない",
    "NO_CASES": "cases が空配列",
    "ALL_CASES_EXCLUDED": "使えるケースが 1 件も無い（全件除外）"
  },
  "補足": [
    "macro と micro の各値は 0〜1 の数値そのまま（丸めなし）",
    "range は使えるケースに対する指標ごとの { min, max }"
  ]
}
*/
export function aggregateBenchmark(cases) {
  if (!Array.isArray(cases)) return { ok: false, reason: "INVALID_INPUT" };
  if (cases.length === 0) return { ok: false, reason: "NO_CASES" };

  const excluded = [];
  const entries = [];
  cases.forEach((item, index) => {
    const checked = validateCase(item, index);
    if (checked.ok) entries.push(checked.entry);
    else excluded.push(checked.entry);
  });

  if (entries.length === 0) return { ok: false, reason: "ALL_CASES_EXCLUDED" };

  // マクロ平均: 使えるケースの指標ごとの単純平均
  const macro = {};
  const range = {};
  for (const name of METRIC_NAMES) {
    const values = entries.map((e) => e[name]);
    macro[name] = mean(values);
    range[name] = rangeOf(values);
  }

  const { micro, method } = microAverage(entries);

  return {
    case_count: cases.length,
    evaluated_count: entries.length,
    failed_count: excluded.length,
    excluded,
    macro,
    micro,
    range,
    method
  };
}
