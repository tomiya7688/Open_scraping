/*
{
  "責務": "handoff-detector を stdio JSON-RPC の部品として公開する",
  "処理": "worker-shim の serveComponent に detect と message_key の操作を登録する。detect は page を detectHandoff へ渡して結果を outputs.result に入れる。message_key は reasons を handoffMessageKey へ渡して outputs.message_key に入れる",
  "補足": "判定は純粋関数の detectHandoff と handoffMessageKey に任せ、認証の回避や突破は行わない。例外を投げない入力仕様のため失敗応答は返さない"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectHandoff, handoffMessageKey } from "./handoff-detector.mjs";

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

  /*
  {
    "責務": "検知理由の配列から利用者へ依頼する文言のキーを返す",
    "処理": "inputs.reasons を handoffMessageKey に渡し、得られたキーを outputs.message_key に入れる",
    "引数": "inputs: { reasons: 検知理由の文字列配列 }",
    "戻り値": "{ message_key: \"solve_captcha\" | \"approve_webauthn\" | \"sign_in\" | \"enter_code\" | null }",
    "副作用": "なし"
  }
  */
  message_key: (inputs) => {
    return { message_key: handoffMessageKey(inputs.reasons) };
  },
});
