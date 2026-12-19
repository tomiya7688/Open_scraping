import { serveComponent } from "../_shared/worker-shim.mjs";
import { filterImages } from "./image-filter.mjs";

/*
{
  "責務": "画像メタデータの除外判定（不正・小サイズ・形式・容量・近似重複）を JSON-RPC の operation として公開する",
  "処理": "serveComponent に operation 名 filter を登録し、inputs.items と任意の inputs.options を filterImages へ渡して戻り値を result に詰める",
  "引数": "serveComponent の handlers。filter は (inputs) => { result } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "filterImages が例外を投げた場合（items が配列でない等）、shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.items（画像メタデータ配列）、inputs.options（省略可）。出力: { result: { kept, rejected } }
  filter: (inputs) => {
    const result = filterImages(inputs.items, inputs.options);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
