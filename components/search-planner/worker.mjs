// 検索計画の worker 起動点。stdio JSON-RPC で受けた要求を search-planner.mjs に渡す。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { allocateEqualShares, makeProfile } from "./search-planner.mjs";

/*
{
  "責務": "検索計画の operation（allocate・make_profile）を worker-shim に登録する",
  "処理": "allocate は total・sources・weights を allocateEqualShares に、make_profile は name・sources・perSourceLimit を makeProfile に渡す",
  "引数": "serveComponent への handlers。キーは manifest の operation 名と一致させる",
  "戻り値": "なし（serveComponent が標準入出力で要求を処理する）"
}
*/
serveComponent({
  allocate: (inputs) =>
    allocateEqualShares({
      total: inputs.total,
      sources: inputs.sources,
      weights: inputs.weights,
    }),
  make_profile: (inputs) =>
    makeProfile({
      name: inputs.name,
      sources: inputs.sources,
      perSourceLimit: inputs.perSourceLimit,
    }),
});
