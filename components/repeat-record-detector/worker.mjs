import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectRepeats } from "./repeat-record-detector.mjs";

/*
{
  "責務": "operation \"detect_repeats\" の入力を detectRepeats に渡し、outputs の形へ変換する",
  "処理": ["inputs.tree を渡す", "失敗時は INVALID_TREE を返す", "成功時は regions と truncated を result 下に入れる"],
  "引数": { "inputs": "{ tree, maxDepth?, maxNodes? }" },
  "戻り値": "失敗時 { ok:false, reason:'INVALID_TREE' }、成功時 { regions, truncated }"
}
*/
function detectOperation(inputs) {
  const v = detectRepeats(inputs.tree, { maxDepth: inputs.maxDepth, maxNodes: inputs.maxNodes });
  if (!v.ok) return { ok: false, reason: "INVALID_TREE" };
  return { regions: v.regions, truncated: v.truncated };
}

// operation "detect_repeats" を接続する
serveComponent({ detect_repeats: (inputs) => detectOperation(inputs) });
