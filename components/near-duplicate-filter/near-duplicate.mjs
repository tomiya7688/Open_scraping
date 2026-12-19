const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/*
{
  "責務": "テキストから shingle（類似判定の単位）の集合を決定的に作る",
  "処理": "空白・句読点で分けた語のうち、日本語を含む語は文字n-gram、それ以外は小文字化した語のn連続を shingle にする。語数や文字数がnに満たない場合は全体を1つの shingle にする",
  "引数": "text: 文字列, size: shingle の大きさ（正の整数）",
  "戻り値": "shingle 文字列の Set"
}
*/
export function buildShingles(text, size) {
  const set = new Set();
  const tokens = text.normalize("NFKC").split(/[\s\p{P}\p{S}]+/u).filter(Boolean);
  const latin = [];
  for (const token of tokens) {
    if (CJK.test(token)) {
      const chars = Array.from(token);
      if (chars.length <= size) set.add("c:" + token);
      else for (let i = 0; i + size <= chars.length; i++) set.add("c:" + chars.slice(i, i + size).join(""));
    } else {
      latin.push(token.toLowerCase());
    }
  }
  if (latin.length > 0 && latin.length <= size) set.add("w:" + latin.join(" "));
  else for (let i = 0; i + size <= latin.length; i++) set.add("w:" + latin.slice(i, i + size).join(" "));
  return set;
}

/*
{
  "責務": "2つの集合の Jaccard 類似度を求める",
  "処理": "共通要素数を和集合の要素数で割る",
  "引数": "a, b: Set",
  "戻り値": "0以上1以下の数値"
}
*/
export function jaccard(a, b) {
  let common = 0;
  for (const v of a) if (b.has(v)) common++;
  const union = a.size + b.size - common;
  return union === 0 ? 0 : common / union;
}

/*
{
  "責務": "Jaccard 類似度による近似重複の判定",
  "処理": "項目を入力順に走査し、最初の項目を代表とする。代表のいずれかと類似度が threshold 以上なら、最初に条件を満たした代表の重複にする。削除はしない",
  "引数": "{ items: [{ id, text }], threshold: 0より大きく1以下, shingleSize?: 正の整数（既定3） }",
  "戻り値": "{ ok:true, kept:[id], duplicates:[{id, of, score}], rejected:[{id, reason}] } または { ok:false, reason }"
}
*/
export function detectNearDuplicates({ items, threshold, shingleSize = 3 } = {}) {
  if (!Array.isArray(items)) return { ok: false, reason: "items_not_array" };
  if (typeof threshold !== "number" || !(threshold > 0 && threshold <= 1)) {
    return { ok: false, reason: "threshold_out_of_range" };
  }
  if (!Number.isInteger(shingleSize) || shingleSize < 1) {
    return { ok: false, reason: "invalid_shingle_size" };
  }
  const kept = [];
  const duplicates = [];
  const rejected = [];
  const reps = [];
  for (const item of items) {
    const id = item !== null && typeof item === "object" ? item.id : undefined;
    if (typeof id !== "string" && typeof id !== "number") {
      rejected.push({ id: null, reason: "missing_id" });
      continue;
    }
    if (typeof item.text !== "string") {
      rejected.push({ id, reason: "text_not_string" });
      continue;
    }
    const shingles = buildShingles(item.text, shingleSize);
    if (shingles.size === 0) {
      rejected.push({ id, reason: "empty_text" });
      continue;
    }
    let hit = null;
    for (const rep of reps) {
      const score = jaccard(shingles, rep.shingles);
      if (score >= threshold) {
        hit = { id, of: rep.id, score };
        break;
      }
    }
    if (hit) duplicates.push(hit);
    else {
      kept.push(id);
      reps.push({ id, shingles });
    }
  }
  return { ok: true, kept, duplicates, rejected };
}
