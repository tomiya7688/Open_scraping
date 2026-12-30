/*
{
  "責務": "フロー内の部品どうしの型の差を埋める、3つの純粋な変換関数",
  "補足": "Node 標準ライブラリのみ。ネットワーク・ファイル書込みは行わない。失敗は { ok:false, reason } で返す"
}
*/

/*
{
  "責務": "byte-items/v1 を record-items/v1 に変換する",
  "処理": "各項目の bytes（base64 文字列または Uint8Array）を UTF-8 として復号する。JSON のオブジェクトならその項目を id と合わせた record にし、それ以外は { id, text: 復号文字列 } にする",
  "引数": "items: { id, bytes } の配列",
  "戻り値": "成功 { ok:true, records }。失敗 { ok:false, reason: items_not_array | item_not_object | missing_id | missing_bytes }"
}
*/
export function bytesToRecords(items) {
  if (!Array.isArray(items)) return { ok: false, reason: "items_not_array" };
  const records = [];
  for (const item of items) {
    if (item === null || typeof item !== "object") return { ok: false, reason: "item_not_object" };
    const id = item.id;
    if (typeof id !== "string" && typeof id !== "number") return { ok: false, reason: "missing_id" };
    let buffer;
    if (typeof item.bytes === "string") buffer = Buffer.from(item.bytes, "base64");
    else if (item.bytes instanceof Uint8Array) buffer = Buffer.from(item.bytes);
    else return { ok: false, reason: "missing_bytes" };
    const decoded = buffer.toString("utf8");
    let parsed;
    try {
      parsed = JSON.parse(decoded);
    } catch {
      parsed = undefined;
    }
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      records.push({ ...parsed, id });
    } else {
      records.push({ id, text: decoded });
    }
  }
  return { ok: true, records };
}

/*
{
  "責務": "exact-duplicate-result/v1 から kept の ID 配列（record-ids/v1）を取り出す",
  "引数": "result: { kept: ID の配列, ... }",
  "戻り値": "成功 { ok:true, ids }。失敗 { ok:false, reason: result_not_object | kept_not_array }"
}
*/
export function extractKeptIds(result) {
  if (result === null || typeof result !== "object" || Array.isArray(result)) {
    return { ok: false, reason: "result_not_object" };
  }
  if (!Array.isArray(result.kept)) return { ok: false, reason: "kept_not_array" };
  return { ok: true, ids: [...result.kept] };
}

/*
{
  "責務": "record-items/v1 を quality-items/v1 に変換する",
  "処理": "各 record の id を保ち、text は record.text（文字列）、無ければ record.name（文字列）を使う",
  "引数": "records: { id, text? または name? } の配列",
  "戻り値": "成功 { ok:true, items: [{ id, text }] }。失敗 { ok:false, reason: records_not_array | record_not_object | missing_id | missing_text }"
}
*/
export function recordsToQualityItems(records) {
  if (!Array.isArray(records)) return { ok: false, reason: "records_not_array" };
  const items = [];
  for (const record of records) {
    if (record === null || typeof record !== "object") return { ok: false, reason: "record_not_object" };
    const id = record.id;
    if (typeof id !== "string" && typeof id !== "number") return { ok: false, reason: "missing_id" };
    const text = typeof record.text === "string" ? record.text : record.name;
    if (typeof text !== "string") return { ok: false, reason: "missing_text" };
    items.push({ id, text });
  }
  return { ok: true, items };
}
