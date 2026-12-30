/*
{
  "責務": "複数の指紋（fingerprint）と候補要素の類似度を求め、抽出の目印が壊れたかを判定して最も近い候補を選ぶ",
  "処理": "入力を検証し、各候補について全指紋との類似度の最大値を求める。重み付き平均（欠けている項目は重みに入れない）で類似度を出し、最良候補が minScore 以上なら ok にする",
  "引数": "input: { fingerprints: [{ tag, id?, classes?, attrs?, text?, path? }], candidates: [同じ形の要素], minScore?: 0〜1の数（既定 0.6） }",
  "戻り値": "成功: { ok: true, best: {index, score}, scores: [{index, score}] } / 不一致: { ok: false, reason: \"no_match\", best, scores } / 候補空: { ok: false, reason: \"no_candidates\" } / 不正: { ok: false, reason: \"invalid_input\" }",
  "エラー": "例外は投げない。入力が不正なら reason: invalid_input を返す",
  "補足": "重み tag 0.3、id 0.2、classes の Jaccard 0.2、attrs の一致割合 0.1、text の一致（正規化後の完全一致または包含）0.1、path の末尾一致（共通する末尾要素数 ÷ 指紋の path 長）0.1。外部ライブラリは使わない"
}
*/
export function matchWrapperFingerprint(input) {
  // 入力の形を検証し、不正なら invalid_input を返す
  if (!isPlainObject(input)) {
    return { ok: false, reason: "invalid_input" };
  }
  const minScore = input.minScore === undefined ? 0.6 : input.minScore;
  if (!isUnitNumber(minScore)) {
    return { ok: false, reason: "invalid_input" };
  }
  if (!Array.isArray(input.fingerprints) || input.fingerprints.length === 0) {
    return { ok: false, reason: "invalid_input" };
  }
  if (!Array.isArray(input.candidates)) {
    return { ok: false, reason: "invalid_input" };
  }
  if (!input.fingerprints.every(isValidElement)) {
    return { ok: false, reason: "invalid_input" };
  }
  if (!input.candidates.every(isValidElement)) {
    return { ok: false, reason: "invalid_input" };
  }
  if (input.candidates.length === 0) {
    return { ok: false, reason: "no_candidates" };
  }

  // 各候補について、全指紋との類似度の最大値を求める
  const scores = input.candidates.map((candidate, index) => {
    const best = Math.max(
      ...input.fingerprints.map((fingerprint) => scoreElement(fingerprint, candidate)),
    );
    return { index, score: round(best) };
  });

  // 最良候補（同点なら先頭）を選ぶ
  let best = scores[0];
  for (const entry of scores) {
    if (entry.score > best.score) {
      best = entry;
    }
  }

  if (best.score >= minScore) {
    return { ok: true, best, scores };
  }
  return { ok: false, reason: "no_match", best, scores };
}

/*
{
  "責務": "1つの指紋と1つの候補要素の類似度（0〜1）を、欠けていない項目の重み付き平均で求める",
  "処理": "tag は必須、id・classes・attrs・text・path は指紋に存在する時だけ重みに入れ、各項目の一致度に重みを掛けて合計し、重みの合計で割る",
  "引数": "fingerprint: 指紋オブジェクト、candidate: 候補要素オブジェクト（いずれも検証済み）",
  "戻り値": "0〜1の数値（未丸め）"
}
*/
function scoreElement(fingerprint, candidate) {
  let total = 0;
  let weightSum = 0;

  // tag は必須項目（大文字小文字を区別しない）
  total += 0.3 * (fingerprint.tag.toLowerCase() === candidate.tag.toLowerCase() ? 1 : 0);
  weightSum += 0.3;

  // id は指紋に存在する時だけ比較する
  if (fingerprint.id !== undefined) {
    total += 0.2 * (fingerprint.id === candidate.id ? 1 : 0);
    weightSum += 0.2;
  }

  // classes は Jaccard 係数で比較する
  if (fingerprint.classes !== undefined) {
    total += 0.2 * jaccard(fingerprint.classes, candidate.classes ?? []);
    weightSum += 0.2;
  }

  // attrs は指紋の各属性について、候補の同名属性が同じ値かを数える
  if (fingerprint.attrs !== undefined) {
    total += 0.1 * attrRatio(fingerprint.attrs, candidate.attrs ?? {});
    weightSum += 0.1;
  }

  // text は正規化後に完全一致または包含なら一致とする（指紋の text が空なら対象外）
  if (fingerprint.text !== undefined && normalizeText(fingerprint.text) !== "") {
    total += 0.1 * textMatches(fingerprint.text, candidate.text ?? "");
    weightSum += 0.1;
  }

  // path は末尾からの共通要素数を指紋の path 長で割る
  if (fingerprint.path !== undefined && fingerprint.path.length > 0) {
    total += 0.1 * trailingRatio(fingerprint.path, candidate.path ?? []);
    weightSum += 0.1;
  }

  return weightSum === 0 ? 0 : total / weightSum;
}

/*
{
  "責務": "2つの文字列配列の Jaccard 係数（積集合の大きさ ÷ 和集合の大きさ）を求める",
  "処理": "両方を集合にし、積集合と和集合の要素数で割る。両方が空なら 1 とする",
  "引数": "a: 文字列配列、b: 文字列配列",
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
  "責務": "指紋の属性のうち、候補で同名かつ同じ値を持つものの割合を求める",
  "処理": "指紋の属性名を走査し、候補の同名属性の値と完全一致するものを数える。指紋に属性が無ければ 1 とする",
  "引数": "fingerprintAttrs: {name: value}、candidateAttrs: {name: value}",
  "戻り値": "0〜1の数値"
}
*/
function attrRatio(fingerprintAttrs, candidateAttrs) {
  const names = Object.keys(fingerprintAttrs);
  if (names.length === 0) {
    return 1;
  }
  const matched = names.filter(
    (name) => Object.prototype.hasOwnProperty.call(candidateAttrs, name)
      && candidateAttrs[name] === fingerprintAttrs[name],
  ).length;
  return matched / names.length;
}

/*
{
  "責務": "指紋の text と候補の text が、正規化後に完全一致または包含の関係かを判定する",
  "処理": "両方を正規化（NFKC、小文字化、空白の連続を1つに、前後の空白除去）し、一方が他方を含むなら 1、そうでなければ 0 を返す",
  "引数": "fingerprintText: 文字列、candidateText: 文字列",
  "戻り値": "1（一致）または 0（不一致）"
}
*/
function textMatches(fingerprintText, candidateText) {
  const expected = normalizeText(fingerprintText);
  const actual = normalizeText(candidateText);
  if (expected === "" || actual === "") {
    return 0;
  }
  return actual.includes(expected) || expected.includes(actual) ? 1 : 0;
}

/*
{
  "責務": "テキストを比較用に正規化する",
  "処理": "NFKC で互換文字を統一し、小文字化し、連続する空白を1つの空白にまとめ、前後の空白を除く",
  "引数": "text: 文字列",
  "戻り値": "正規化後の文字列"
}
*/
function normalizeText(text) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/*
{
  "責務": "指紋の path と候補の path の末尾からの共通要素数の割合を求める",
  "処理": "両配列の末尾から比較し、一致する要素数を数える。指紋の path 長で割る",
  "引数": "fingerprintPath: 文字列配列（空でないこと）、candidatePath: 文字列配列",
  "戻り値": "0〜1の数値"
}
*/
function trailingRatio(fingerprintPath, candidatePath) {
  let common = 0;
  while (
    common < fingerprintPath.length
    && common < candidatePath.length
    && fingerprintPath[fingerprintPath.length - 1 - common]
      === candidatePath[candidatePath.length - 1 - common]
  ) {
    common += 1;
  }
  return common / fingerprintPath.length;
}

/*
{
  "責務": "要素（指紋または候補）の形が仕様を満たすかを判定する",
  "処理": "tag が文字列であることを必須とし、id・classes・attrs・text・path は存在する場合のみ型を検査する",
  "引数": "value: 検査対象の値",
  "戻り値": "仕様を満たすなら true、そうでなければ false"
}
*/
function isValidElement(value) {
  if (!isPlainObject(value) || typeof value.tag !== "string") {
    return false;
  }
  if (value.id !== undefined && typeof value.id !== "string") {
    return false;
  }
  if (value.classes !== undefined
    && !(Array.isArray(value.classes) && value.classes.every((c) => typeof c === "string"))) {
    return false;
  }
  if (value.attrs !== undefined
    && (!isPlainObject(value.attrs)
      || !Object.values(value.attrs).every((v) => typeof v === "string"))) {
    return false;
  }
  if (value.text !== undefined && typeof value.text !== "string") {
    return false;
  }
  if (value.path !== undefined
    && !(Array.isArray(value.path) && value.path.every((p) => typeof p === "string"))) {
    return false;
  }
  return true;
}

/*
{
  "責務": "値がプレーンなオブジェクト（配列でない非null）かを判定する",
  "処理": "typeof が object で null でなく、配列でもないことを確認する",
  "引数": "value: 検査対象の値",
  "戻り値": "true または false"
}
*/
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": "値が 0 以上 1 以下の有限な数値かを判定する",
  "処理": "number 型、有限、0 以上 1 以下を確認する",
  "引数": "value: 検査対象の値",
  "戻り値": "true または false"
}
*/
function isUnitNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/*
{
  "責務": "類似度を小数第4位で丸め、比較と表示の揺れを抑える",
  "処理": "10000 倍して四捨五入し、10000 で割る",
  "引数": "value: 数値",
  "戻り値": "丸めた数値"
}
*/
function round(value) {
  return Math.round(value * 10000) / 10000;
}
