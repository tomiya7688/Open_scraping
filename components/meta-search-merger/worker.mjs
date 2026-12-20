import { serveComponent } from "../_shared/worker-shim.mjs";
import { mergeSearchResults } from "./meta-search-merger.mjs";

/*
{
  "責務": { "mergeResultsOperation": "operation \"merge_results\" の入力を mergeSearchResults に渡し、outputs の形へ変換する" },
  "処理": [
    "inputs.lists と inputs.k を mergeSearchResults に渡す",
    "失敗時はその reason をそのまま返す",
    "成功時は merged を outputs に入れる"
  ],
  "引数": { "inputs": "{ lists, k? }" },
  "戻り値": { "result": "失敗時 { ok:false, reason }、成功時 { merged }" }
}
*/
function mergeResultsOperation(inputs) {
  const v = mergeSearchResults(inputs.lists, { k: inputs.k });
  if (!v.ok) return { ok: false, reason: v.reason };
  return { merged: v.merged };
}

// operation "merge_results" を接続する
serveComponent({ merge_results: (inputs) => mergeResultsOperation(inputs) });
