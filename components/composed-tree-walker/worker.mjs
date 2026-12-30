import { serveComponent } from "../_shared/worker-shim.mjs";
import { walkComposed } from "./composed-tree-walker.mjs";

/*
{
  "責務": { "walkOperation": "operation \"walk_composed\" の入力を walkComposed に渡し、outputs の形へ変換する" },
  "処理": [
    "inputs.tree、maxDepth、maxElements を walkComposed に渡す",
    "tree が不正なら INVALID_TREE を返す",
    "成功時は elements と truncated を返す"
  ],
  "引数": { "inputs": "{ tree, maxDepth?, maxElements? }" },
  "戻り値": { "result": "失敗時 { ok:false, reason:'INVALID_TREE' }、成功時 { elements, truncated }" }
}
*/
function walkOperation(inputs) {
  const v = walkComposed(inputs.tree, { maxDepth: inputs.maxDepth, maxElements: inputs.maxElements });
  if (!v.ok) return { ok: false, reason: "INVALID_TREE" };
  return { elements: v.elements, truncated: v.truncated };
}

// operation "walk_composed" を接続する
serveComponent({ walk_composed: (inputs) => walkOperation(inputs) });
