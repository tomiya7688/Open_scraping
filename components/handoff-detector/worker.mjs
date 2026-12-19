/*
{
  "責務": "handoff-detector を stdio JSON-RPC の部品として公開する",
  "処理": "worker-shim の serveComponent に detect 操作を登録し、page を detectHandoff へ渡して結果を outputs.result に入れる",
  "補足": "判定は純粋関数の detectHandoff に任せ、認証の回避や突破は行わない。例外を投げない入力仕様のため失敗応答は返さない"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectHandoff } from "./handoff-detector.mjs";

serveComponent({
  /*
  {
    "責務": "ページ要約から handoff の要否と理由を判定する",
    "引数": "inputs: { page: 取得済みページ要約 }",
    "戻り値": "{ result: { handoff: boolean, reasons: string[] } }",
    "副作用": "なし"
  }
  */
  detect: (inputs) => {
    const result = detectHandoff(inputs.page);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  },
});
