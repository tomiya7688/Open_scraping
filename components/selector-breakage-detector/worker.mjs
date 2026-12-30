import { serveComponent } from "../_shared/worker-shim.mjs";
import { detectSelectorBreakage } from "./selector-breakage-detector.mjs";

/*
{
  "責務": "operation \"detect_breakage\" の入力を detectSelectorBreakage に渡し、判定結果を result として返す",
  "処理": [
    "inputs を detectSelectorBreakage に渡す",
    "ok:false（入力不正・件数超過）は失敗結果としてそのまま返す",
    "成功時は判定結果を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ fingerprints?: 指紋の配列, candidates?: 候補要素の配列, threshold?: 0〜1の数 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗は { ok:false, reason }、成功は { result: { results, broken } }",
  "補足": "壊れた指紋が含まれても失敗にはしない。operation の出力契約は result のみとする"
}
*/
function detectOperation(inputs) {
  const outcome = detectSelectorBreakage(inputs);
  if (outcome.ok === false) return outcome;
  const { results, broken } = outcome;
  return { result: { results, broken } };
}

// operation "detect_breakage" を detectOperation に接続する
serveComponent({
  detect_breakage: detectOperation
});
