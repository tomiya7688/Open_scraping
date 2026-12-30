/*
{
  "責務": "ID の配列で項目の配列から部品を選ぶ純粋関数。直列接続のための型変換を担う",
  "処理": "records を元の順序で走査し、ids に含まれる ID の項目だけを残す。ids のうち records に無いものを missing に列挙する",
  "引数": "records: 項目の配列 [{ id, ... }]。ids: ID の配列。options: { idField?: 項目の ID フィールド名（既定 \"id\"） }。null は未指定（{}）と同じ扱い",
  "戻り値": "成功 { ok: true, selected: 選ばれた項目の配列, missing: records に無かった ID の配列 }。失敗 { ok: false, reason }",
  "補足": "入力は変更しない。records の不正な要素（オブジェクトでない・ID が無い）は選ばれない"
}
*/
export function projectRecords(records, ids, options = {}) {
  if (!Array.isArray(records)) return { ok: false, reason: "records_not_array" };
  if (!Array.isArray(ids)) return { ok: false, reason: "ids_not_array" };

  // null の options は未指定と同じ既定値として扱う
  const opts = options ?? {};
  // 項目から ID を取り出すフィールド名（既定は id）
  const idField = typeof opts.idField === "string" ? opts.idField : "id";

  // 選ぶ ID の集合（高速に判定するため）
  const wanted = new Set();
  for (const id of ids) {
    if (typeof id === "string" || typeof id === "number") wanted.add(id);
  }

  // 元の順序を保って、ID が選ばれている項目だけを残す
  const selected = [];
  // records に現れた ID の集合（missing の判定に使う）
  const present = new Set();
  for (const record of records) {
    if (record === null || typeof record !== "object") continue;
    const id = record[idField];
    if (typeof id !== "string" && typeof id !== "number") continue;
    present.add(id);
    if (wanted.has(id)) selected.push(record);
  }

  // ids のうち records に無いものを、ids の順序で重複なしに列挙する
  const missing = [];
  const seenMissing = new Set();
  for (const id of ids) {
    if (typeof id !== "string" && typeof id !== "number") {
      // 型が ID として使えないものも、見つからなかった扱いにする
      missing.push(id);
      continue;
    }
    if (present.has(id) || seenMissing.has(id)) continue;
    seenMissing.add(id);
    missing.push(id);
  }

  return { ok: true, selected, missing };
}
