/*
{
  "責務": "複数フィルターの判定（keep/reject/review）を1つの採否に組み合わせる純粋関数を提供する",
  "処理": "各項目のverdictsを、mode（all/any）と review の扱いに従って kept/rejected/review のいずれか1つに振り分ける。元データや入力は変更しない",
  "補足": "外部ライブラリを使わない。不正入力は例外にせず ok:false を返す"
}
*/

// 判定値の許可リスト
const VERDICT_VALUES = new Set(["keep", "reject", "review"]);
// 組み合わせモードの許可リスト
const MODES = new Set(["all", "any"]);

/*
{
  "責務": "1項目のフィルター判定を、mode に従って最終判定へ組み合わせる",
  "処理": "mode が all の時は reject があれば reject、なければ review があれば review、全て keep なら keep。mode が any の時は keep があれば keep、なければ review があれば review、全て reject なら reject",
  "引数": "verdicts: { フィルター名: 判定値 }（検証済みであること）, mode: \"all\" | \"any\"",
  "戻り値": "\"keep\" | \"reject\" | \"review\""
}
*/
function decide(verdicts, mode) {
  const values = Object.values(verdicts);
  const has = (v) => values.includes(v);
  if (mode === "all") {
    if (has("reject")) return "reject";
    if (has("review")) return "review";
    return "keep";
  }
  // mode が any の場合
  if (has("keep")) return "keep";
  if (has("review")) return "review";
  return "reject";
}

/*
{
  "責務": "入力全体の形と組み合わせ条件を検証する",
  "処理": "items が配列か、各項目が id（文字列か数値）と verdicts（空でないオブジェクト）を持つか、id が重複しないか、判定値が許可リスト内か、mode が all/any のどちらかを確認する",
  "引数": "items: 項目の配列, mode: 組み合わせモード",
  "戻り値": "問題なしは { ok: true }、問題ありは { ok: false, reason: 理由の文字列 }"
}
*/
function validate(items, mode) {
  if (!MODES.has(mode)) {
    return { ok: false, reason: "invalid_mode" };
  }
  if (!Array.isArray(items)) {
    return { ok: false, reason: "items_not_array" };
  }
  const seen = new Set();
  for (const item of items) {
    if (item === null || typeof item !== "object") {
      return { ok: false, reason: "item_not_object" };
    }
    const { id, verdicts } = item;
    if (typeof id !== "string" && typeof id !== "number") {
      return { ok: false, reason: "invalid_id" };
    }
    if (seen.has(id)) {
      return { ok: false, reason: "duplicate_id" };
    }
    seen.add(id);
    if (verdicts === null || typeof verdicts !== "object" || Array.isArray(verdicts)) {
      return { ok: false, reason: "missing_verdicts" };
    }
    const names = Object.keys(verdicts);
    if (names.length === 0) {
      return { ok: false, reason: "empty_verdicts" };
    }
    for (const name of names) {
      if (!VERDICT_VALUES.has(verdicts[name])) {
        return { ok: false, reason: "unknown_verdict" };
      }
    }
  }
  return { ok: true };
}

/*
{
  "責務": "フィルター判定の結果を、all/any の組み合わせルールで kept・rejected・review に振り分ける",
  "処理": "入力を検証し、問題がなければ各項目を入力順に decide で判定して振り分ける。全ての id は必ずいずれか1つの配列に入り、元の入力は消さない。reasons には各 id の判定内訳（mode、判定、フィルター別判定の写し）を入れる",
  "引数": "{ items: [{ id, verdicts: { フィルター名: \"keep\"|\"reject\"|\"review\" } }], mode: \"all\"|\"any\" }",
  "戻り値": "成功時 { ok: true, kept: [id], rejected: [id], review: [id], reasons: { [id]: { mode, decision, verdicts } } }。不正入力時 { ok: false, reason: 理由の文字列 }",
  "補足": "reasons のキーは id を文字列化したもの。同じ id が複数回あると不正入力扱い"
}
*/
export function combineVerdicts(input) {
  const { items, mode } = input ?? {};
  const check = validate(items, mode);
  if (!check.ok) return check;

  const result = { ok: true, kept: [], rejected: [], review: [], reasons: {} };
  for (const { id, verdicts } of items) {
    const decision = decide(verdicts, mode);
    result[decision === "keep" ? "kept" : decision === "reject" ? "rejected" : "review"].push(id);
    result.reasons[id] = { mode, decision, verdicts: { ...verdicts } };
  }
  return result;
}
