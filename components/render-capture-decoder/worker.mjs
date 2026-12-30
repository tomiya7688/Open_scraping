import { serveComponent } from "../_shared/worker-shim.mjs";
import { inspectCapture } from "./render-capture-decoder.mjs";

/*
{
  "責務": "描画結果の画像データの形式と寸法を JSON-RPC の operation inspect_capture として公開する",
  "処理": "serveComponent に operation 名 inspect_capture を登録し、inspectCapture の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。inspect_capture は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "inspectCapture が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.data_base64, inputs.mime, inputs.max_base64_length。出力: format, width, height, mismatch
  inspect_capture: (inputs) => {
    const decoded = inspectCapture(inputs);
    if (!decoded.ok) return decoded;
    return decoded.value;
  }
});
