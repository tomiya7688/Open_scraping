/*
{
  "責務": "取得済み項目の内製品質フィルター（文字数・読取可否の割合・バイト数の範囲で keep / reject を判定する）",
  "処理": "rules を検証し、項目を入力順に走査する。text 項目は文字数（コードポイント数）と読めない文字の割合を、bytes 項目はバイト数を評価する。外部ライブラリは使わず、元の項目は変更しない",
  "引数": "items: [{ id, text?, bytes? }] の配列 / rules: { minLength?, maxLength?, minReadableRatio?, minBytes?, maxBytes? }（省略可）",
  "戻り値": "正常時 { ok: true, kept: [id], rejected: [{ id, reason }] }。入力が不正なら { ok: false, reason }"
}
*/

// 読取不能文字とみなす U+FFFD（置換文字）
const REPLACEMENT_CHAR = "\uFFFD";
// 制御文字（改行・タブ・復帰は読めている文字として扱う）
const CONTROL_CHAR = /\p{Cc}/u;

/*
{
  "責務": "rules の各値が仕様どおりかを確かめる",
  "処理": "未指定（undefined）の値は省略扱いにする。数値の型・範囲と、min と max の大小関係を確認する",
  "引数": "rules: 検証対象のオブジェクト（undefined 可）",
  "戻り値": "{ ok: true, rules: 正規化した規則 } または { ok: false, reason: 理由文字列 }"
}
*/
function normalizeRules(rules) {
  if (rules === undefined) {
    return { ok: true, rules: {} };
  }
  if (rules === null || typeof rules !== "object" || Array.isArray(rules)) {
    return { ok: false, reason: "rules_not_object" };
  }
  const out = {};
  const intKeys = ["minLength", "maxLength", "minBytes", "maxBytes"];
  for (const key of intKeys) {
    const value = rules[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 0) {
      return { ok: false, reason: `invalid_rule:${key}` };
    }
    out[key] = value;
  }
  if (rules.minReadableRatio !== undefined) {
    const value = rules.minReadableRatio;
    if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 1) {
      return { ok: false, reason: "invalid_rule:minReadableRatio" };
    }
    out.minReadableRatio = value;
  }
  if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
    return { ok: false, reason: "invalid_rule:length_range" };
  }
  if (out.minBytes !== undefined && out.maxBytes !== undefined && out.minBytes > out.maxBytes) {
    return { ok: false, reason: "invalid_rule:bytes_range" };
  }
  return { ok: true, rules: out };
}

/*
{
  "責務": "text 項目の読取可否の割合を求める",
  "処理": "コードポイント単位で走査し、制御文字（\\t \\n \\r を除く）と U+FFFD を読めない文字として数える。空文字は全て読めるものとして 1 を返す",
  "引数": "text: 文字列",
  "戻り値": "読めない文字を除いたコードポイントの割合（0 以上 1 以下の数値）"
}
*/
function readableRatio(text) {
  const chars = Array.from(text);
  if (chars.length === 0) return 1;
  let unreadable = 0;
  for (const ch of chars) {
    if (ch === REPLACEMENT_CHAR) {
      unreadable += 1;
    } else if (CONTROL_CHAR.test(ch) && ch !== "\t" && ch !== "\n" && ch !== "\r") {
      unreadable += 1;
    }
  }
  return (chars.length - unreadable) / chars.length;
}

/*
{
  "責務": "1件の項目を規則で評価し、keep か reject の理由を返す",
  "処理": "項目の形（id・text または bytes）を確認し、text があれば文字数と読取可否、bytes があればバイト数を順に評価する。最初に失敗した理由を返す",
  "引数": "item: 入力項目 / rules: 正規化済みの規則",
  "戻り値": "{ keep: true } または { keep: false, reason: 理由文字列 }"
}
*/
function judgeItem(item, rules) {
  if (item === null || typeof item !== "object") return { keep: false, reason: "invalid_item" };
  const hasId = typeof item.id === "string" || typeof item.id === "number";
  const hasText = typeof item.text === "string";
  const hasBytes = typeof item.bytes === "number" && Number.isFinite(item.bytes) && item.bytes >= 0;
  if (!hasId || (!hasText && !hasBytes)) return { keep: false, reason: "invalid_item" };

  if (hasText) {
    const length = Array.from(item.text).length;
    if (rules.minLength !== undefined && length < rules.minLength) return { keep: false, reason: "too_short" };
    if (rules.maxLength !== undefined && length > rules.maxLength) return { keep: false, reason: "too_long" };
    if (rules.minReadableRatio !== undefined && readableRatio(item.text) < rules.minReadableRatio) {
      return { keep: false, reason: "unreadable" };
    }
  }
  if (hasBytes) {
    if (rules.minBytes !== undefined && item.bytes < rules.minBytes) return { keep: false, reason: "too_small_bytes" };
    if (rules.maxBytes !== undefined && item.bytes > rules.maxBytes) return { keep: false, reason: "too_large_bytes" };
  }
  return { keep: true };
}

/*
{
  "責務": "取得済み項目の内製品質フィルター。項目ごとに keep / reject を判定する",
  "処理": "items が配列か、rules が仕様どおりかを確認する。項目を入力順に judgeItem で評価し、keep の id と reject の {id, reason} を入力順に集める。元の項目は変更しない",
  "引数": "items: [{ id, text?, bytes? }] の配列 / rules: { minLength?, maxLength?, minReadableRatio?, minBytes?, maxBytes? }（省略可）",
  "戻り値": "{ ok: true, kept: [id], rejected: [{ id, reason }] }。items が配列でない、または rules が不正なら { ok: false, reason }。項目単位の不正は rejected の invalid_item",
  "補足": "引数自体が null の場合は未指定と同じく空オブジェクトとして扱い、items_not_array で失敗を返す"
}
*/
export function judgeQuality(arg) {
  // 引数が null・未指定の場合は空オブジェクトとして扱う
  const { items, rules } = arg ?? {};
  if (!Array.isArray(items)) {
    return { ok: false, reason: "items_not_array" };
  }
  const normalized = normalizeRules(rules);
  if (!normalized.ok) {
    return { ok: false, reason: normalized.reason };
  }
  const kept = [];
  const rejected = [];
  for (const item of items) {
    const verdict = judgeItem(item, normalized.rules);
    const id = item !== null && typeof item === "object" ? item.id ?? null : null;
    if (verdict.keep) {
      kept.push(id);
    } else {
      rejected.push({ id, reason: verdict.reason });
    }
  }
  return { ok: true, kept, rejected };
}
