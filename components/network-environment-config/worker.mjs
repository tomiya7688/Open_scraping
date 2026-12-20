/*
{
  "責務": "network-environment-config 部品を実行環境のstdio JSON-RPCワーカーとして公開する",
  "処理": "normalizeNetworkConfigOutputs を operation 名 normalize_network_config に対応付け、serveComponent で待ち受ける。config を受け取り、戻り値 { normalized, warnings } を outputs とする。失敗は reason を持つ値として返り、shim が failed の operation-result にする",
  "引数": "なし（起動時に標準入出力で RPC を受け付ける）",
  "戻り値": "なし（serveComponent が標準入出力を占有する）",
  "補足": "manifest.json の operations.normalize_network_config の inputs（config）と outputs（normalized, warnings）に対応する"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { normalizeNetworkConfigOutputs } from "./network-environment-config.mjs";

serveComponent({
  // config を正規化し、normalized と warnings を返す。失敗は { ok: false, reason } のまま返す
  normalize_network_config: ({ config }) => normalizeNetworkConfigOutputs(config)
});
