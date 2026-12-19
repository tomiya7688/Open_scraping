// 近似重複フィルターの worker 起動点。stdio JSON-RPC で受けた要求を near-duplicate.mjs に渡す。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectNearDuplicates } from "./near-duplicate.mjs";

/*
{
  "責務": "近似重複フィルターの operation（detect）を worker-shim に登録する",
  "処理": "detect の入力 items・threshold・shingleSize を detectNearDuplicates に渡す。shingleSize が省略されれば既定値 3 が使われる",
  "引数": "serveComponent への handlers。キーは manifest の operation 名と一致させる",
  "戻り値": "なし（serveComponent が標準入出力で要求を処理する）"
}
*/
serveComponent({
  detect: (inputs) =>
    detectNearDuplicates({
      items: inputs.items,
      threshold: inputs.threshold,
      shingleSize: inputs.shingleSize,
    }),
});
