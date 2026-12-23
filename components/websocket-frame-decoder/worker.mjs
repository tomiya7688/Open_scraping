import { serveComponent } from "../_shared/worker-shim.mjs";
import { decodeFrames } from "./websocket-frame-decoder.mjs";

/*
{
  "責務": "operation \"decode_frames\" の入力 bytes を decodeFrames に渡し、確定したフレームの配列を result として返す",
  "処理": [
    "inputs.bytes が文字列でなければ INVALID_INPUT を返す",
    "文字列なら decodeFrames で先頭から全フレームを解析する",
    "解析が失敗したら、その { ok:false, reason } をそのまま返す",
    "成功したら frames キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ bytes: フレーム列を base64 にした文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "不正な入力や解析失敗は { ok:false, reason }、成功時は { frames: [{ fin, opcode, masked, payload_text | payload_base64 }] }",
  "補足": "operation の出力契約は frames のみとする"
}
*/
function decodeOperation(inputs) {
  if (typeof inputs.bytes !== "string") return { ok: false, reason: "INVALID_INPUT" };
  const result = decodeFrames(inputs.bytes);
  if (!result.ok) return { ok: false, reason: result.reason };
  return { frames: result.frames };
}

// operation "decode_frames" を decodeOperation に接続する
serveComponent({
  decode_frames: decodeOperation
});
