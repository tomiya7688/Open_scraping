/*
{
  "責務": "端から端の抽出結果について、網羅度・精度の代理指標・来歴整合を集計する",
  "処理": "項目を走査し、必須フィールドが全て埋まっている項目の割合（網羅度）、必須フィールド値のうち有効な値の割合（精度の代理指標）、source 欠落・capturedAt 欠落・source 空の来歴不整合を求める。外部通信・ファイル書込はしない",
  "引数": "{ items: [{ id, fields: {name: value}, provenance: {source, capturedAt} }], requiredFields: 必須フィールド名の配列 }",
  "戻り値": "{ total, coverage, validRate, provenanceIssues: [{ id, reason }], ok }",
  "補足": "引数自体が null の場合は未指定と同じく空オブジェクトとして扱い、空の報告（ok: false）を返す"
}
*/
export function buildQualityReport(arg) {
  // 引数が null・未指定の場合は空オブジェクトとして扱う
  const { items, requiredFields } = arg ?? {};
  // 入力が配列でない場合は空として扱う
  const list = Array.isArray(items) ? items : [];
  const required = Array.isArray(requiredFields) ? requiredFields : [];

  const total = list.length;
  let coveredCount = 0;
  let validValueCount = 0;
  const provenanceIssues = [];

  for (const item of list) {
    const isObject = item !== null && typeof item === "object";
    const id = isObject && item.id !== undefined ? item.id : null;
    const fields = isObject && item.fields !== null && typeof item.fields === "object" ? item.fields : {};

    // 必須フィールドごとに有効な値かを判定する
    let allFilled = true;
    for (const name of required) {
      if (isFilled(fields[name])) {
        validValueCount += 1;
      } else {
        allFilled = false;
      }
    }
    if (allFilled) coveredCount += 1;

    // 来歴の整合を確認する（欠落と空を区別する）
    const provenance = isObject && item.provenance !== null && typeof item.provenance === "object" ? item.provenance : {};
    const source = provenance.source;
    if (source === undefined || source === null) {
      provenanceIssues.push({ id, reason: "source_missing" });
    } else if (typeof source === "string" && source.trim() === "") {
      provenanceIssues.push({ id, reason: "source_empty" });
    }
    const capturedAt = provenance.capturedAt;
    if (capturedAt === undefined || capturedAt === null || (typeof capturedAt === "string" && capturedAt.trim() === "")) {
      provenanceIssues.push({ id, reason: "capturedAt_missing" });
    }
  }

  // 分母0の場合は 0 とする
  const coverage = total === 0 ? 0 : coveredCount / total;
  const evaluatedValues = total * required.length;
  const validRate = evaluatedValues === 0 ? 0 : validValueCount / evaluatedValues;

  return {
    total,
    coverage,
    validRate,
    provenanceIssues,
    ok: provenanceIssues.length === 0 && total > 0
  };
}

/*
{
  "責務": "フィールド値が有効（未入力でない）かを判定する",
  "処理": "undefined・null・空文字（空白のみを含む）・空配列を未入力とみなし、それ以外を有効とする",
  "引数": "value: フィールドの値",
  "戻り値": "有効なら true、未入力なら false"
}
*/
function isFilled(value) {
  // 未定義と null は未入力
  if (value === undefined || value === null) return false;
  // 空文字（空白のみを含む）は未入力
  if (typeof value === "string") return value.trim() !== "";
  // 空配列は未入力
  if (Array.isArray(value)) return value.length > 0;
  return true;
}
