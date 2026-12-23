import { serveComponent } from "../_shared/worker-shim.mjs";
import { decodeMsgpackBase64 } from "./msgpack-decoder.mjs";

/*
{
  "責務": "operation \"decode_msgpack\" の入力 bytes（base64 文字列）を decodeMsgpackBase64 に渡し、復号した値を value として返す",
  "処理": [
    "inputs.bytes が文字列でなければ INVALID_INPUT を返す",
    "文字列なら decodeMsgpackBase64 で 1 つの MessagePack を復号する",
    "復号に失敗したら、その reason を含む失敗結果をそのまま返す",
    "成功時は復号した値を value キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ bytes: 標準 base64 の文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "不正な入力や復号失敗は { ok:false, reason }、成功時は { value }",
  "補足": "operation の出力契約は value のみとする"
}
*/
function decodeOperation(inputs) {
  if (typeof inputs.bytes !== "string") return { ok: false, reason: "INVALID_INPUT" };
  const result = decodeMsgpackBase64(inputs.bytes);
  if (!result.ok) return result;
  return { value: result.value };
}

// operation "decode_msgpack" を decodeOperation に接続する
serveComponent({
  decode_msgpack: decodeOperation
});
