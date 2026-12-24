import { serveComponent } from "../_shared/worker-shim.mjs";
import { checkProvenanceConsistency } from "./provenance-consistency-checker.mjs";

/*
{
  "責務": "operation \"check_consistency\" の入力を checkProvenanceConsistency に渡し、検査結果を result として返す",
  "処理": [
    "inputs を checkProvenanceConsistency に渡す",
    "invalid_input の失敗結果だけはそのまま返す",
    "それ以外は問題の有無にかかわらず検査結果を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ records: [{ id, sourceUrl?, fetchedAt?, fetchId? }], fetches: [{ id, url, fetchedAt }] }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "入力が不正なら { ok:false, reason:'invalid_input' }、それ以外は { result: { ok, issues } }",
  "補足": [
    "問題が見つかったことは検査の成功として扱い、issues を result に残す",
    "operation の出力契約は result のみとする"
  ]
}
*/
function checkOperation(inputs) {
  const result = checkProvenanceConsistency(inputs);
  if (result.ok === false && result.reason === "invalid_input") return result;
  return { result };
}

// operation "check_consistency" を checkOperation に接続する
serveComponent({
  check_consistency: checkOperation
});
