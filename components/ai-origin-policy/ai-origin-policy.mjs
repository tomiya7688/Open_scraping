/*
{
  "責務": "既存のAI来歴フィルター（ai-text-origin-filter）の判定結果を、利用者が選んだモードで除外・保留・保持に振り分ける純粋関数",
  "処理": "モードを検証し、項目ごとに判定結果から来歴（provenance.origin）を決める。decision が keep 以外の項目を、モードに従って除外（exclude）または保留（hold）へ入れ、それ以外と keep モードの全項目は kept に入れる。判定が無い項目は検知なしとして keep 扱いにする。入力を変更せず、新しい配列を返す。通信・ファイル書込はしない",
  "引数": "{ items: 項目の配列（各項目は任意で assessment を持つ。assessment は assessTextOrigin の戻り値の origin, decision, reasons）, mode: \"exclude\" | \"hold\" | \"keep\" }",
  "戻り値": "成功時 { ok: true, mode, kept: 残す項目の配列, excluded: 除外した項目の配列, review: 保留した項目の配列 }。失敗時 { ok: false, reason: \"unknown_mode\" | \"invalid_items\" }。各項目には provenance: { origin, policy } が付く",
  "補足": "引数自体が null の場合は未指定と同じく空オブジェクトとして扱い、unknown_mode で失敗を返す"
}
*/
export function applyAiOriginPolicy(arg) {
  // 引数が null・未指定の場合は空オブジェクトとして扱う
  const { items, mode } = arg ?? {};
  // 未知のモードは処理前に拒否する
  if (mode !== "exclude" && mode !== "hold" && mode !== "keep") {
    return { ok: false, reason: "unknown_mode" };
  }
  // 項目は配列であり、各要素がオブジェクトでなければならない
  if (!Array.isArray(items) || items.some((item) => item === null || typeof item !== "object" || Array.isArray(item))) {
    return { ok: false, reason: "invalid_items" };
  }

  const kept = [];
  const excluded = [];
  const review = [];

  for (const item of items) {
    // 判定が無い項目は「検知なし」として扱う
    const assessment = item.assessment ?? { origin: "unknown", decision: "keep", reasons: ["NO_ORIGIN_EVIDENCE"] };
    const provenance = { origin: provenanceOf(assessment), policy: mode };
    const tagged = { ...item, provenance };

    // 判定が keep の項目はモードに関係なく残す
    if (assessment.decision === "keep" || mode === "keep") {
      kept.push(tagged);
    } else if (mode === "exclude") {
      excluded.push(tagged);
    } else {
      review.push(tagged);
    }
  }

  return { ok: true, mode, kept, excluded, review };
}

/*
{
  "責務": "既存フィルターの判定から provenance.origin を決める",
  "処理": [
    "AI系の origin（user_labeled_ai, source_claimed_ai, suspected_ai）を ai_suspected にする",
    "user_labeled_human を human_or_unchecked にする",
    "それ以外（unknown, conflicted, mixed、判定なし）を unknown にする"
  ],
  "引数": "{ origin }: 既存フィルターの assessment.origin を含むオブジェクト",
  "戻り値": "\"ai_suspected\" | \"unknown\" | \"human_or_unchecked\" のいずれか"
}
*/
function provenanceOf(assessment) {
  // AI の疑いまたは AI 申告がある
  if (["user_labeled_ai", "source_claimed_ai", "suspected_ai"].includes(assessment.origin)) {
    return "ai_suspected";
  }
  // 人間のラベルがある
  if (assessment.origin === "user_labeled_human") {
    return "human_or_unchecked";
  }
  // 根拠不足・矛盾・混在は来歴不明として扱う
  return "unknown";
}
