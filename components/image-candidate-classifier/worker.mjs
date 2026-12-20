import { serveComponent } from "../_shared/worker-shim.mjs";
import { classifyImages } from "./image-candidate-classifier.mjs";

/*
{
  "責務": "画像候補の role 付けを JSON-RPC の operation classify_images として公開する",
  "処理": "serveComponent に operation 名 classify_images を登録し、inputs.candidates を classifyImages へ渡して戻り値を outputs に詰める",
  "引数": "serveComponent の handlers。classify_images は (inputs) => { classified } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "classifyImages が例外を投げた場合（candidates が配列でない等）、shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.candidates（画像候補配列）。出力: { classified }
  classify_images: (inputs) => classifyImages(inputs.candidates)
});
