// 検索計画の worker 起動点。stdio JSON-RPC で受けた要求を search-planner.mjs に渡す。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { allocateEqualShares, makeProfile } from "./search-planner.mjs";

/*
{
  "責務": "検索計画の operation（allocate・make_profile）を worker-shim に登録する",
  "処理": "allocate は total・sources・weights を allocateEqualShares に、make_profile は name・sources・perSourceLimit を makeProfile に渡す。成功時は ok を除いた結果を manifest の outputs キー（allocate は allocations、make_profile は profile）に包んで返す。失敗（ok:false）はそのまま返し、shim が reason を error.code にして failed にする",
  "引数": "serveComponent への handlers。キーは manifest の operation 名と一致させる",
  "戻り値": "なし（serveComponent が標準入出力で要求を処理する）"
}
*/
serveComponent({
  allocate: (inputs) => {
    const result = allocateEqualShares({
      total: inputs.total,
      sources: inputs.sources,
      weights: inputs.weights,
    });
    if (result.ok === false) return result;
    // ok を除き、manifest の outputs.allocations に包む
    return { allocations: result.allocations };
  },
  make_profile: (inputs) => {
    const result = makeProfile({
      name: inputs.name,
      sources: inputs.sources,
      perSourceLimit: inputs.perSourceLimit,
    });
    if (result.ok === false) return result;
    // ok を除き、manifest の outputs.profile に包む
    return { profile: result.profile };
  },
});
