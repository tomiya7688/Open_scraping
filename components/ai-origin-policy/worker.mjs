/*
{
  "責務": "ai-origin-policy 部品を実行環境のstdio JSON-RPCワーカーとして公開する",
  "処理": "applyAiOriginPolicy を operation 名 apply に対応付け、serveComponent で待ち受ける。成功時の戻り値から ok フィールドを除き outputs とする。失敗（ok:false）はそのまま返し、shim が failed にする",
  "引数": "なし（起動時に標準入出力で RPC を受け付ける）",
  "戻り値": "なし（serveComponent が標準入出力を占有する）",
  "補足": "manifest.json の operations.apply の inputs（items, mode）と outputs（mode, kept, excluded, review）に対応する"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { applyAiOriginPolicy } from "./ai-origin-policy.mjs";

serveComponent({
  // 入力 { items, mode } を判定関数へ渡し、成功時は ok を除いた結果を返す
  apply: (inputs) => {
    const result = applyAiOriginPolicy(inputs);
    // 失敗（ok:false）の結果は形を変えずに返し、shim が failed にする
    if (!result.ok) return result;
    const { ok, ...outputs } = result;
    return outputs;
  }
});
