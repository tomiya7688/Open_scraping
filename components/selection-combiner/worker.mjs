/*
{
  "責務": "selection-combiner を stdio JSON-RPC の部品として公開する",
  "処理": "worker-shim の serveComponent に combine 操作を登録し、入力を combineVerdicts へ渡す。組み合わせ結果は outputs.result に入れ、入力不正は ok:false の reason を失敗として返す",
  "補足": "純粋関数の結果は変更せず、通信とフレーム処理は worker-shim に任せる"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { combineVerdicts } from "./selection-combiner.mjs";

serveComponent({
  /*
  {
    "責務": "combine 操作の入力 { items, mode } を判定し、結果を outputs.result として返す",
    "引数": "inputs: { items: 判定の配列, mode: \"all\" | \"any\" }",
    "戻り値": "成功時 { result: 組み合わせ結果 }。入力不正時は { ok: false, reason } をそのまま返し、shim が failed にする",
    "副作用": "なし"
  }
  */
  combine: (inputs) => {
    const result = combineVerdicts(inputs);
    return result.ok === false ? result : { result };
  },
});
