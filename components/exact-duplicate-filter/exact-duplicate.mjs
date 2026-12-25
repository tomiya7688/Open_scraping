import { createHash } from "node:crypto";

/*
{
  "責務": "出典の2つの値が同じとみなせるかを判定する",
  "処理": "同一参照なら同じとみなす。そうでなければ JSON.stringify の結果を比べる。循環参照や BigInt で変換に失敗した場合は例外を投げず、同じとはみなさない",
  "引数": "a: 任意の値, b: 任意の値",
  "戻り値": "同じとみなせれば true、それ以外は false",
  "副作用": "なし",
  "エラー": "例外は投げない（変換に失敗した場合は false）"
}
*/
function isSameSource(a, b) {
  if (a === b) {
    return true;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    // 循環参照や BigInt の出典は JSON にできないため、同一参照以外は別の出典として扱う
    return false;
  }
}

/*
{
  "責務": "バイト列のSHA-256一致による完全一致の重複判定",
  "処理": "項目を入力順に走査し、最初の項目を代表とし、同じハッシュの以降の項目を重複として代表idに対応付ける。代表ごとの出典は統合する。削除はしない",
  "引数": "items: { id, bytes(Buffer|Uint8Array), sources? } の配列",
  "戻り値": "{ kept: 代表idの配列, duplicates: [{id, of, sources}], rejected: [{index, id, reason}], sources: {代表id: 出典の和集合} }。sources は null プロトタイプのオブジェクトで、id が __proto__ でも自身のキーとして保持される",
  "エラー": "例外は投げない。出典に循環参照や BigInt があっても統合時に例外を投げず、同一参照以外は別の出典として残す",
  "補足": "sources の結果は Object.create(null) で作るため、Object.prototype の値と衝突しない"
}
*/
export function detectExactDuplicates(items) {
  const result = { kept: [], duplicates: [], rejected: [], sources: Object.create(null) };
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
        if (!merged.some((m) => isSameSource(m, s))) merged.push(s);
      }
    }
  });
  return result;
}
