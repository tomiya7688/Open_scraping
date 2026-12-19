import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectExactDuplicates } from "./exact-duplicate.mjs";

/*
{
  "責務": "JSON-RPC の入力（bytes が base64 文字列）を detectExactDuplicates に渡せる形へ変換する",
  "処理": "items が配列なら各要素を走査し、bytes が文字列なら base64 として Buffer にする。それ以外の値はそのまま残す（detectExactDuplicates 側で missing_bytes として扱う）",
  "引数": "items: JSON 由来の項目配列 [{ id, bytes(base64 文字列), sources? }]",
  "戻り値": "変換後の項目配列。items が配列でなければそのまま返す",
  "補足": "JSON では Uint8Array を表現できないため、base64 文字列を受け付ける。これは本ワーカー独自の入力規約である"
}
*/
function toByteItems(items) {
  if (!Array.isArray(items)) return items;
  return items.map((item) => {
    if (item === null || typeof item !== "object" || typeof item.bytes !== "string") return item;
    return { ...item, bytes: Buffer.from(item.bytes, "base64") };
  });
}

// operation "detect" を exact-duplicate.mjs の detectExactDuplicates に接続する
serveComponent({
  // 入力: inputs.items。出力: { result } の形で返す
  detect: (inputs) => {
    const result = detectExactDuplicates(toByteItems(inputs.items));
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
