import { serveComponent } from "../_shared/worker-shim.mjs";
import { classifyWebtable } from "./webtable-classifier.mjs";

/*
{
  "責務": "operation \"classify_table\" の入力を classifyWebtable に渡し、判定結果を result として返す",
  "処理": [
    "inputs を classifyWebtable に渡す",
    "invalid_input の失敗結果はそのまま返す",
    "成功時は判定結果を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ rows: string[][], hasTh?: boolean, hasCaption?: boolean, nestedTableCount?: number }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "不正な入力は { ok:false, reason:'invalid_input' }、成功時は { result: { ok, kind, confidence, reasons } }",
  "補足": "operation の出力契約は result のみとする"
}
*/
function classifyOperation(inputs) {
  const result = classifyWebtable(inputs);
  if (result.ok === false) return result;
  return { result };
}

// operation "classify_table" を classifyOperation に接続する
serveComponent({
  classify_table: classifyOperation
});
