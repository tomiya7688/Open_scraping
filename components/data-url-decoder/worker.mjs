import { serveComponent } from "../_shared/worker-shim.mjs";
import { decodeDataUrl } from "./data-url-decoder.mjs";

/*
{
  "責務": "operation \"decode\" の入力を decodeDataUrl に渡し、復号したバイト列を JSON で送れる形へ変換する",
  "処理": [
    "inputs.input と inputs.maxBytes を decodeDataUrl に渡す",
    "decodeDataUrl が ok:false を返した場合は、その reason をそのまま返す（shim が failed とコードに使う）",
    "成功時は Buffer を base64 文字列にし、mime と size_bytes と併せて result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ input: data URL 文字列, maxBytes: 復号後に許容する最大バイト数 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }、成功時は { result: { mime, size_bytes, bytes_base64 } }",
  "補足": "JSON では Buffer を表現できないため base64 で返す。この規約は本ワーカー独自のものである"
}
*/
function decodeOperation(inputs) {
  const decoded = decodeDataUrl(inputs.input, { maxBytes: inputs.maxBytes });
  if (!decoded.ok) return decoded;
  return {
    result: {
      mime: decoded.mime,
      size_bytes: decoded.bytes.length,
      bytes_base64: decoded.bytes.toString("base64")
    }
  };
}

// operation "decode" を data-url-decoder.mjs の decodeDataUrl に接続する
serveComponent({
  // 入力: inputs.input と inputs.maxBytes。出力: { result } の形で返す
  decode: (inputs) => decodeOperation(inputs)
});
