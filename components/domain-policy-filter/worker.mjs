/*
{
  "責務": "domain-policy-filter 部品を実行環境のstdio JSON-RPCワーカーとして公開する",
  "処理": "filterByDomainPolicy を operation 名 filter に対応付け、serveComponent で待ち受ける。candidates を items、policy をそのまま渡し、戻り値 { kept, rejected } を outputs とする。不正な入力は関数が例外を投げ、shim が COMPONENT_ERROR にする",
  "引数": "なし（起動時に標準入出力で RPC を受け付ける）",
  "戻り値": "なし（serveComponent が標準入出力を占有する）",
  "補足": "manifest.json の operations.filter の inputs（candidates, policy）と outputs（kept, rejected）に対応する。policy 省略時は関数側で空のポリシーとして扱う"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { filterByDomainPolicy } from "./domain-policy-filter.mjs";

serveComponent({
  // candidates と policy を判定関数へ渡し、結果の kept と rejected をそのまま返す
  filter: ({ candidates, policy }) => filterByDomainPolicy(candidates, policy)
});
