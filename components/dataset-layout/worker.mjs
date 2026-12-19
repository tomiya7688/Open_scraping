/*
{
  "責務": "dataset-layout 部品を実行環境のstdio JSON-RPCワーカーとして公開する",
  "処理": "planDatasetLayout を operation 名 plan に対応付け、serveComponent で待ち受ける。成功時の戻り値から ok フィールドを除き outputs とする。失敗（ok:false）はそのまま返し、shim が failed にする",
  "引数": "なし（起動時に標準入出力で RPC を受け付ける）",
  "戻り値": "なし（serveComponent が標準入出力を占有する）",
  "補足": "manifest.json の operations.plan の inputs（name, version, records, sourceUrls, snapshotAt）と outputs（name, version, files）に対応する。ファイルへの書込みは行わない"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { planDatasetLayout } from "./dataset-layout.mjs";

serveComponent({
  // 入力のキーをそのまま planDatasetLayout の引数へ渡し、成功時は ok を除いた結果を返す
  plan: (inputs) => {
    const result = planDatasetLayout(inputs);
    // 失敗（ok:false）の結果は形を変えずに返し、shim が failed にする
    if (!result.ok) return result;
    const { ok, ...outputs } = result;
    return outputs;
  }
});
