// 1 回の分類で結果に載せるブロック数の上限。超えた分は結果に含めず truncated を true にする。
const MAX_BLOCKS = 10000;

// 既定の閾値。リンク密度は jusText の既定値（0.2）、文字数は jusText の length_low / length_high に合わせる。
export const DEFAULT_THRESHOLDS = Object.freeze({
  maxLinkDensity: 0.2,
  shortLength: 70,
  longLength: 200
});

// 定型文になりやすいタグ（ナビ・フッター等）
const BOILERPLATE_TAGS = new Set(["nav", "footer", "header", "aside", "menu", "form"]);

// 本文になりやすいタグ（段落・記事・引用）
const MAIN_TAGS = new Set(["p", "article", "blockquote"]);

// 分類結果のラベル（本文・定型文・不明）
export const LABELS = Object.freeze({
  main: "main",
  boilerplate: "boilerplate",
  unknown: "unknown"
});

/*
{
  "責務": { "hasOwn": "オブジェクトが自身のプロパティとして key を持つかを判定する" },
  "処理": [ "Object.prototype.hasOwnProperty を呼ぶ" ],
  "引数": {
    "object": "調べる対象（オブジェクト以外でも可）",
    "key": "プロパティ名"
  },
  "戻り値": { "result": "自身のプロパティなら true、それ以外は false" }
}
*/
function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/*
{
  "責務": { "isPlainRecord": "閾値の上書きとして扱えるオブジェクトかを判定する" },
  "処理": [ "null・配列・非オブジェクトを除外する" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "通常のオブジェクトなら true" }
}
*/
function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/*
{
  "責務": { "resolveThresholds": "閾値の上書きを検査し、既定値とマージした閾値と却下された項目名を返す" },
  "処理": [
    "上書きが通常のオブジェクトでなければ既定値をそのまま返す",
    "maxLinkDensity は 0 以上 1 以下の有限な数だけ受け付ける",
    "shortLength と longLength は 0 以上の有限な数だけ受け付ける",
    "受け付けない値は既定値に戻し、項目名を rejected に入れる",
    "shortLength が longLength より大きい組み合わせは両方を既定値に戻す"
  ],
  "引数": { "overrides": "閾値の上書き（{ maxLinkDensity, shortLength, longLength } の一部。null 可）" },
  "戻り値": {
    "thresholds": "検査後の閾値 { maxLinkDensity, shortLength, longLength }",
    "rejected": "却下された項目名の配列"
  },
  "補足": [ "上書きの値が未指定（undefined）の項目は既定値として扱い、却下に数えない" ]
}
*/
function resolveThresholds(overrides) {
  const thresholds = { ...DEFAULT_THRESHOLDS };
  const rejected = [];
  if (!isPlainRecord(overrides)) return { thresholds, rejected };

  // 0 以上の有限な数かを判定する
  const isNonNegativeNumber = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

  if (hasOwn(overrides, "maxLinkDensity") && overrides.maxLinkDensity !== undefined) {
    const v = overrides.maxLinkDensity;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) {
      thresholds.maxLinkDensity = v;
    } else {
      rejected.push("maxLinkDensity");
    }
  }

  for (const key of ["shortLength", "longLength"]) {
    if (!hasOwn(overrides, key) || overrides[key] === undefined) continue;
    if (isNonNegativeNumber(overrides[key])) {
      thresholds[key] = overrides[key];
    } else {
      rejected.push(key);
    }
  }

  // 短い文字数の閾値が長い閾値を超える組み合わせは意味を持たないため、文字数の上書きを両方取り消す
  if (thresholds.shortLength > thresholds.longLength) {
    for (const key of ["shortLength", "longLength"]) {
      if (!rejected.includes(key) && overrides[key] !== undefined) rejected.push(key);
    }
    thresholds.shortLength = DEFAULT_THRESHOLDS.shortLength;
    thresholds.longLength = DEFAULT_THRESHOLDS.longLength;
  }

  return { thresholds, rejected };
}

/*
{
  "責務": { "toCount": "リンク文字数の値を 0 以上の有限な数に直す" },
  "処理": [ "数値で有限かつ 0 以上ならそのまま返す", "それ以外（負数・NaN・非数値）は 0 にする" ],
  "引数": { "value": "link_text_length の値" },
  "戻り値": { "count": "0 以上の有限な数" }
}
*/
function toCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/*
{
  "責務": { "classifyOne": "1 つのテキストブロックを本文・定型文・不明のいずれかに分類し、理由を付ける" },
  "処理": [
    "ブロックがオブジェクトでなければ不明（INVALID_BLOCK）にする",
    "text を文字（コードポイント）単位で数え、0 なら不明（EMPTY_TEXT）にする",
    "リンク文字数を文字数以下に丸めてリンク密度を求める",
    "リンク密度が maxLinkDensity を超えれば定型文（LINK_DENSITY_HIGH）にする",
    "文字数が longLength 以上なら本文（LONG_TEXT）にする",
    "定型文のタグなら定型文（BOILERPLATE_TAG）にする",
    "本文のタグで文字数が shortLength 以上なら本文（MAIN_TAG）にする",
    "文字数が shortLength 未満なら不明（SHORT_TEXT）、それ以外は不明（MEDIUM_TEXT）にする"
  ],
  "引数": {
    "block": "{ text: 本文文字列, link_text_length: リンク文字数, tag: タグ名 }",
    "thresholds": "検査済みの閾値 { maxLinkDensity, shortLength, longLength }"
  },
  "戻り値": { "classification": "{ label: 'main' | 'boilerplate' | 'unknown', reason: 判定理由の文字列 }" },
  "補足": [
    "text が文字列でなければ空文字として扱う",
    "tag が文字列でなければ空文字として扱い、前後の空白と大文字小文字を無視する",
    "link_text_length が負数・NaN・非数値なら 0 として扱う"
  ]
}
*/
function classifyOne(block, thresholds) {
  if (!isPlainRecord(block)) return { label: LABELS.unknown, reason: "INVALID_BLOCK" };

  const text = typeof block.text === "string" ? block.text : "";
  // 文字数はサロゲートペアを 1 文字として数える
  const length = Array.from(text).length;
  if (length === 0) return { label: LABELS.unknown, reason: "EMPTY_TEXT" };

  // リンク文字数は本文の文字数を超えないように丸める
  const linkLength = Math.min(toCount(block.link_text_length), length);
  const density = linkLength / length;
  const tag = typeof block.tag === "string" ? block.tag.trim().toLowerCase() : "";

  // 判定は上から順に行い、最初に当てはまった理由を返す
  if (density > thresholds.maxLinkDensity) return { label: LABELS.boilerplate, reason: "LINK_DENSITY_HIGH" };
  if (length >= thresholds.longLength) return { label: LABELS.main, reason: "LONG_TEXT" };
  if (BOILERPLATE_TAGS.has(tag)) return { label: LABELS.boilerplate, reason: "BOILERPLATE_TAG" };
  if (MAIN_TAGS.has(tag) && length >= thresholds.shortLength) return { label: LABELS.main, reason: "MAIN_TAG" };
  if (length < thresholds.shortLength) return { label: LABELS.unknown, reason: "SHORT_TEXT" };
  return { label: LABELS.unknown, reason: "MEDIUM_TEXT" };
}

/*
{
  "責務": { "classifyBlocks": "テキストブロックの配列を、リンク密度・文字数・タグから本文・定型文・不明に分類する" },
  "処理": [
    "上書きの閾値を検査し、既定値とマージする",
    "blocks が配列でなければ空配列として扱う",
    "先頭から MAX_BLOCKS 件までを classifyOne で分類する",
    "入力と同じ順序の結果配列を作り、超過した場合は truncated を true にする"
  ],
  "引数": {
    "blocks": "[{ text, link_text_length, tag }] の配列（配列でない場合は空として扱う）",
    "overrides": "閾値の上書き（{ maxLinkDensity, shortLength, longLength } の一部。省略や null 可）"
  },
  "戻り値": {
    "result": "{ labels: [{ label, reason }], thresholds, rejected_overrides: 却下項目名の配列, truncated: 真偽値 }"
  },
  "エラー": "例外は投げない。不正な入力は既定値または不明（INVALID_BLOCK 等）として扱う",
  "副作用": "なし（入力を変更しない）",
  "補足": [
    "labels の順序は blocks の順序と一致する",
    "判定理由は必ず reason に入る"
  ]
}
*/
export function classifyBlocks(blocks, overrides) {
  const { thresholds, rejected } = resolveThresholds(overrides);
  const list = Array.isArray(blocks) ? blocks : [];
  // 疎な配列でも結果を大きくしすぎないよう、件数を上限で打ち切る
  const count = Math.min(list.length, MAX_BLOCKS);

  const labels = [];
  for (let i = 0; i < count; i += 1) {
    labels.push(classifyOne(list[i], thresholds));
  }

  return {
    labels,
    thresholds,
    rejected_overrides: rejected,
    truncated: list.length > MAX_BLOCKS
  };
}
