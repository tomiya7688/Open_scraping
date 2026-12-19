import { serveComponent } from "../_shared/worker-shim.mjs";
import { scoreFields } from "./extraction-metrics.mjs";

/*
{
  "責務": "抽出結果の評価（フィールド単位の精度・再現率・F1）を JSON-RPC の operation として公開する",
  "処理": "serveComponent に operation 名 score を登録し、inputs.cases を scoreFields へ渡して戻り値を result に詰める",
  "引数": "serveComponent の handlers。score は (inputs) => { result } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "scoreFields が例外を投げた場合、shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.cases（[{ id, expected, actual }]）。出力: { result: scoreFields の戻り値 }
  score: (inputs) => {
    const result = scoreFields(inputs.cases);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
