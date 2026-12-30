// 品質フィルターの worker 起動点。stdio JSON-RPC で受けた要求を quality-filter.mjs に渡す。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { judgeQuality } from "./quality-filter.mjs";

/*
{
  "責務": "品質フィルターの operation（judge）を worker-shim に登録する",
  "処理": "judge の入力 items・rules を judgeQuality に渡す。rules が省略されれば全項目を keep する。成功時は ok を除き、manifest の outputs（kept・rejected）を直接返す。失敗（ok:false）はそのまま返し、shim が reason を error.code にして failed にする",
  "引数": "serveComponent への handlers。キーは manifest の operation 名と一致させる",
  "戻り値": "なし（serveComponent が標準入出力で要求を処理する）"
}
*/
serveComponent({
  judge: (inputs) => {
    const result = judgeQuality({ items: inputs.items, rules: inputs.rules });
    if (result.ok === false) return result;
    // ok を除いて manifest の outputs キーに合わせる
    const { ok: _ok, ...outputs } = result;
    return outputs;
  },
});
