import { createHash } from "node:crypto";

/*
{
  "責務": "バイト列のSHA-256一致による完全一致の重複判定",
  "処理": "項目を入力順に走査し、最初の項目を代表とし、同じハッシュの以降の項目を重複として代表idに対応付ける。削除はしない",
  "引数": "items: { id, bytes(Buffer|Uint8Array), sources? } の配列",
  "戻り値": "{ kept: 代表idの配列, duplicates: [{id, of, sources}], rejected: [{index, id, reason}], sources: {代表id: 出典の和集合} }"
}
*/
export function detectExactDuplicates(items) {
  const result = { kept: [], duplicates: [], rejected: [], sources: {} };
  if (!Array.isArray(items)) {
    result.rejected.push({ index: -1, id: null, reason: "items_not_array" });
    return result;
  }
  // ハッシュから代表idへの対応
  const firstById = new Map();
  items.forEach((item, index) => {
    if (item === null || typeof item !== "object") {
      result.rejected.push({ index, id: null, reason: "item_not_object" });
      return;
    }
    const id = item.id;
    if (typeof id !== "string" && typeof id !== "number") {
      result.rejected.push({ index, id: null, reason: "missing_id" });
      return;
    }
    if (!(item.bytes instanceof Uint8Array)) {
      result.rejected.push({ index, id, reason: "missing_bytes" });
      return;
    }
    const sources = Array.isArray(item.sources) ? item.sources : [];
    const hash = createHash("sha256").update(item.bytes).digest("hex");
    const rep = firstById.get(hash);
    if (rep === undefined) {
      firstById.set(hash, id);
      result.kept.push(id);
      result.sources[id] = [...sources];
    } else {
      result.duplicates.push({ id, of: rep, sources: [...sources] });
      // 代表の出典に未登録のものだけ追加する
      const merged = result.sources[rep];
      for (const s of sources) {
        if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(s))) merged.push(s);
      }
    }
  });
  return result;
}
