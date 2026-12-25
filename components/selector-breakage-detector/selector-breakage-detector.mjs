// 既定の閾値（これ以上の類似度を「まだ一致する」とみなす）
const DEFAULT_THRESHOLD = 0.6;
// 指紋の件数の上限。これを超える入力は処理せず too_many_fingerprints を返す
const MAX_FINGERPRINTS = 1000;
// 候補の件数の上限。これを超える入力は処理せず too_many_candidates を返す
const MAX_CANDIDATES = 10000;
// classes と path の要素数の上限。これを超える要素は invalid_input にする
const MAX_LIST_LENGTH = 256;
// 類似度の重み（合計 1）。tag は完全一致、classes は Jaccard 係数、path は末尾の近さで評価する
const WEIGHTS = { tag: 0.4, classes: 0.3, path: 0.3 };

/*
{
  "責務": "保存済みの要素指紋と現在の DOM 候補を比べ、各指紋がまだ一致するか壊れたかを判定する",
  "処理": [
    "入力を検証する。null・undefined の引数は既定値（閾値 0.6、空配列）として扱う",
    "件数の上限を超えたら too_many_* を返す",
    "各指紋について全候補との類似度を求め、最も高い候補を選ぶ（同点なら先頭）",
    "類似度が閾値以上なら matched、未満（候補が0件を含む）なら broken とする",
    "内部で例外が起きても投げず、invalid_input を返す"
  ],
  "引数": {
    "input": "{ fingerprints?: [{ tag, classes?, text_hash?, path? }], candidates?: [同じ形の要素], threshold?: 0〜1の数（既定 0.6） }"
  },
  "戻り値": "成功: { ok: true, results: [{ index, status, candidate_index, score }], broken: [壊れた指紋の index] } / 不正: { ok: false, reason }",
  "エラー": {
    "invalid_input": "入力の型や形が仕様に合わない、または閾値が 0〜1 の有限数でない",
    "too_many_fingerprints": "指紋の件数が上限（1000件）を超えた",
    "too_many_candidates": "候補の件数が上限（10000件）を超えた"
  },
  "補足": "text_hash は形式だけを検査し、類似度には使わない。類似度は小数第4位で丸める"
}
*/
export function detectSelectorBreakage(input) {
  try {
    return detect(input);
  } catch {
    // 想定外の例外（getter の例外など）は呼び出し側へ投げず、入力不正として返す
    return invalid();
  }
}

/*
{
  "責務": "detectSelectorBreakage の本体。入力を検証し、指紋ごとの判定結果を組み立てる",
  "処理": [
    "input が null・undefined なら空オブジェクトとして扱う",
    "threshold・fingerprints・candidates の既定値を補い、型と件数を検査する",
    "要素の形を検査してから、指紋ごとに最良候補を求めて判定する"
  ],
  "引数": { "rawInput": "呼び出し側から渡された入力（任意の値）" },
  "戻り値": "{ ok: true, results, broken } または { ok: false, reason }"
}
*/
function detect(rawInput) {
  const input = rawInput ?? {};
  if (!isPlainObject(input)) {
    return invalid();
  }

  // null・undefined は既定値として扱う
  const threshold = input.threshold ?? DEFAULT_THRESHOLD;
  if (!isUnitNumber(threshold)) {
    return invalid();
  }
  const fingerprints = input.fingerprints ?? [];
  const candidates = input.candidates ?? [];
  if (!Array.isArray(fingerprints) || !Array.isArray(candidates)) {
    return invalid();
  }
  if (fingerprints.length > MAX_FINGERPRINTS) {
    return { ok: false, reason: "too_many_fingerprints" };
  }
  if (candidates.length > MAX_CANDIDATES) {
    return { ok: false, reason: "too_many_candidates" };
  }
  if (!allValid(fingerprints) || !allValid(candidates)) {
    return invalid();
  }

  // 指紋ごとに、全候補との類似度から最も高いものを選んで判定する
  const results = [];
  for (let index = 0; index < fingerprints.length; index += 1) {
    const fingerprint = fingerprints[index];
    let best = null;
    for (let c = 0; c < candidates.length; c += 1) {
      const score = round(scoreElement(fingerprint, candidates[c]));
      // 同点の場合は先に見つかった候補を残す
      if (best === null || score > best.score) {
        best = { index: c, score };
      }
    }
    const score = best === null ? 0 : best.score;
    const status = best !== null && score >= threshold ? "matched" : "broken";
    results.push({
      index,
      status,
      candidate_index: best === null ? null : best.index,
      score
    });
  }

  const broken = results.filter((entry) => entry.status === "broken").map((entry) => entry.index);
  return { ok: true, results, broken };
}

/*
{
  "責務": "1つの指紋と1つの候補要素の類似度（0〜1）を、重み付きの和で求める",
  "処理": "tag の完全一致（大文字小文字を区別しない）、classes の Jaccard 係数、path の末尾の近さを WEIGHTS で重み付けして合計する",
  "引数": {
    "fingerprint": "検証済みの指紋（tag は文字列、classes と path は配列）",
    "candidate": "検証済みの候補要素"
  },
  "戻り値": "0〜1の数値（未丸め）"
}
*/
function scoreElement(fingerprint, candidate) {
  const tagScore = fingerprint.tag.toLowerCase() === candidate.tag.toLowerCase() ? 1 : 0;
  const classesScore = jaccard(fingerprint.classes, candidate.classes);
  const pathScore = suffixSimilarity(fingerprint.path, candidate.path);
  return WEIGHTS.tag * tagScore + WEIGHTS.classes * classesScore + WEIGHTS.path * pathScore;
}

/*
{
  "責務": "2つの文字列配列の Jaccard 係数（積集合の大きさ ÷ 和集合の大きさ）を求める",
  "処理": "両方を集合にし、積集合と和集合の要素数で割る。両方が空なら 1 とする",
  "引数": {
    "a": "文字列配列",
    "b": "文字列配列"
  },
  "戻り値": "0〜1の数値"
}
*/
function jaccard(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) {
    return 1;
  }
  let intersection = 0;
  for (const value of setA) {
    if (setB.has(value)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return intersection / union;
}

/*
{
  "責務": "2つの path の末尾からの共通要素数の割合を求め、path の近さを表す",
  "処理": "両配列の末尾から一致する要素数を数え、長い方の長さで割る。両方が空なら 1、片方だけ空なら 0 とする",
  "引数": {
    "a": "文字列配列（指紋の path）",
    "b": "文字列配列（候補の path）"
  },
  "戻り値": "0〜1の数値"
}
*/
function suffixSimilarity(a, b) {
  if (a.length === 0 && b.length === 0) {
    return 1;
  }
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  let common = 0;
  while (
    common < a.length
    && common < b.length
    && a[a.length - 1 - common] === b[b.length - 1 - common]
  ) {
    common += 1;
  }
  return common / Math.max(a.length, b.length);
}

/*
{
  "責務": "要素配列の全要素が仕様を満たすかを判定する",
  "処理": "添字で全要素を走査し、疎な配列の欠け（undefined）も不正として扱う",
  "引数": { "list": "検査対象の配列" },
  "戻り値": "全要素が仕様を満たせば true、そうでなければ false"
}
*/
function allValid(list) {
  for (let i = 0; i < list.length; i += 1) {
    if (!isValidElement(list[i])) {
      return false;
    }
  }
  return true;
}

/*
{
  "責務": "指紋または候補要素の形が仕様を満たすかを判定する",
  "処理": [
    "プレーンなオブジェクトであることを確認する",
    "tag は空でない文字列を必須とする",
    "classes と path は省略または null なら空配列とし、配列なら要素数と各要素の型を検査する",
    "text_hash は省略または null を許し、存在する場合は文字列であることを検査する"
  ],
  "引数": { "value": "検査対象の値" },
  "戻り値": "仕様を満たすなら true、そうでなければ false"
}
*/
function isValidElement(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  if (typeof value.tag !== "string" || value.tag === "") {
    return false;
  }
  if (!isStringList(value.classes ?? [])) {
    return false;
  }
  if (!isStringList(value.path ?? [])) {
    return false;
  }
  if (value.text_hash !== undefined && value.text_hash !== null && typeof value.text_hash !== "string") {
    return false;
  }
  return true;
}

/*
{
  "責務": "値が上限以内の文字列配列かを判定する",
  "処理": "配列であり、要素数が MAX_LIST_LENGTH 以下で、各要素が文字列であることを確認する",
  "引数": { "value": "検査対象の値" },
  "戻り値": "true または false"
}
*/
function isStringList(value) {
  return Array.isArray(value)
    && value.length <= MAX_LIST_LENGTH
    && value.every((item) => typeof item === "string");
}

/*
{
  "責務": "値がプレーンなオブジェクト（配列でない非null）かを判定する",
  "処理": "typeof が object で null でなく、配列でもないことを確認する",
  "引数": { "value": "検査対象の値" },
  "戻り値": "true または false"
}
*/
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": "閾値として使える 0 以上 1 以下の有限な数値かを判定する",
  "処理": "number 型、有限、0 以上 1 以下を確認する",
  "引数": { "value": "検査対象の値" },
  "戻り値": "true または false"
}
*/
function isUnitNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/*
{
  "責務": "入力不正を表す失敗結果を作る",
  "処理": "reason を invalid_input にした失敗オブジェクトを返す",
  "引数": {},
  "戻り値": "{ ok: false, reason: \"invalid_input\" }"
}
*/
function invalid() {
  return { ok: false, reason: "invalid_input" };
}

/*
{
  "責務": "類似度を小数第4位で丸め、比較と表示の揺れを抑える",
  "処理": "10000 倍して四捨五入し、10000 で割る",
  "引数": { "value": "数値" },
  "戻り値": "丸めた数値"
}
*/
function round(value) {
  return Math.round(value * 10000) / 10000;
}
