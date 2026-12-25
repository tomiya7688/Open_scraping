import { serveComponent } from "../_shared/worker-shim.mjs";
import { classifyBlocks } from "./boilerplate-block-classifier.mjs";

/*
{
  "責務": "operation \"classify_blocks\" の入力を classifyBlocks に渡し、分類結果を返す",
  "処理": [
    "inputs が通常のオブジェクトでなければ空の入力として扱う",
    "inputs.blocks と inputs.thresholds を classifyBlocks に渡す",
    "分類結果（labels・thresholds・rejected_overrides・truncated）をそのまま返す"
  ],
  "引数": {
    "inputs": "{ blocks: [{ text, link_text_length, tag }], thresholds: 閾値の上書き（省略可） }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "成功時は分類結果のオブジェクト。不正な入力は既定値として扱い、失敗にはしない",
  "補足": "classifyBlocks は例外を投げない設計のため、この operation も失敗を返さない"
}
*/
function classifyOperation(inputs) {
  const source = inputs !== null && typeof inputs === "object" ? inputs : {};
  return classifyBlocks(source.blocks, source.thresholds);
}

// operation "classify_blocks" を classifyOperation に接続する
serveComponent({
  classify_blocks: classifyOperation
});
