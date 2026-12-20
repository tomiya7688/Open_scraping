import { serveComponent } from "../_shared/worker-shim.mjs";
import { decodeCbor, decodeProtobuf } from "./binary-payload-decoder.mjs";

/*
{
  "責務": "JSON-RPC の入力（bytes_base64 文字列）を Uint8Array に変換する",
  "処理": [
    "文字列でなければ missing_bytes_base64 の失敗を返す",
    "標準的な base64（パディング込み、空白なし）の形式か確認する",
    "形式が正しければ Uint8Array にする"
  ],
  "引数": { "text": "JSON 由来の base64 文字列" },
  "戻り値": { "ok": "成功なら true", "bytes": "Uint8Array", "reason": "失敗時の理由" },
  "エラー": {
    "missing_bytes_base64": "文字列ではない",
    "invalid_base64": "base64 の文字種または長さが不正"
  },
  "補足": [ "Buffer.from の黙殺動作を避けるため、形式を先に厳密に検査する" ]
}
*/
function decodeBase64Input(text) {
  if (typeof text !== "string") return { ok: false, reason: "missing_bytes_base64" };
  // 4 文字単位で、末尾に 0〜2 個のパディングだけを許す
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) {
    return { ok: false, reason: "invalid_base64" };
  }
  return { ok: true, bytes: new Uint8Array(Buffer.from(text, "base64")) };
}

// operation "decode_protobuf" を decodeProtobuf に接続する。出力は { result: { fields } }
serveComponent({
  /*
  {
    "責務": "decode_protobuf の入力を復号し、フィールド一覧を result として返す",
    "処理": [ "bytes_base64 を検査して Uint8Array にする", "decodeProtobuf を呼ぶ", "成功時は fields を result に入れる" ],
    "引数": { "inputs": "{ bytes_base64: base64 文字列 }" },
    "戻り値": { "result": "{ fields: [...] }。失敗時は { ok: false, reason }" }
  }
  */
  decode_protobuf: (inputs) => {
    const input = decodeBase64Input(inputs.bytes_base64);
    if (!input.ok) return input;
    const decoded = decodeProtobuf(input.bytes);
    if (!decoded.ok) return decoded;
    return { result: { fields: decoded.fields } };
  },
  /*
  {
    "責務": "decode_cbor の入力を復号し、中間表現の項目を result として返す",
    "処理": [ "bytes_base64 を検査して Uint8Array にする", "decodeCbor を呼ぶ", "成功時は value を result に入れる" ],
    "引数": { "inputs": "{ bytes_base64: base64 文字列 }" },
    "戻り値": { "result": "中間表現の項目。失敗時は { ok: false, reason }" }
  }
  */
  decode_cbor: (inputs) => {
    const input = decodeBase64Input(inputs.bytes_base64);
    if (!input.ok) return input;
    const decoded = decodeCbor(input.bytes);
    if (!decoded.ok) return decoded;
    return { result: decoded.value };
  }
});
