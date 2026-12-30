import { serveComponent } from "../_shared/worker-shim.mjs";
import { classifyMedia } from "./media-format-registry.mjs";

/*
{
  "責務": "動画候補の形式判定を JSON-RPC の operation classify_media として公開する",
  "処理": "serveComponent に operation 名 classify_media を登録し、inputs.candidate を classifyMedia へ渡して戻り値を classification に詰める",
  "引数": "serveComponent の handlers。classify_media は (inputs) => { classification } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "classifyMedia が例外を投げた場合（candidate がオブジェクトでない等）、shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.candidate（動画候補オブジェクト）。出力: { classification }
  classify_media: (inputs) => ({ classification: classifyMedia(inputs.candidate) })
});
