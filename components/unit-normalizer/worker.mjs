import { serveComponent } from "../_shared/worker-shim.mjs";
import { normalizeUnit } from "./unit-normalizer.mjs";

/*
{
  "責務": "operation \"normalize_unit\" の入力を normalizeUnit に渡し、結果を契約どおり outputs.result に包むか、失敗として返す",
  "処理": [
    "inputs.raw を normalizeUnit の raw に渡す",
    "inputs.source が指定されていれば options.source として渡す。省略時は options を空にして出典を結果に含めない",
    "結果が ok:false なら、包まずにそのまま返し、shim が status failed（error.code = reason）にする",
    "結果が ok:true（欠損を含む）なら { result } に包み、status succeeded にする"
  ],
  "引数": {
    "inputs": "{ raw: 単位付きの文字列, source?: 出典 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "成功: { result: normalizeUnit の結果オブジェクト }。失敗: { ok: false, reason }（shim が failed に変換する）",
  "補足": "欠損（missing:true）は ok:true の正常な結果として succeeded にする"
}
*/
function normalizeUnitOperation(inputs) {
  const options = inputs.source !== undefined ? { source: inputs.source } : {};
  const result = normalizeUnit(inputs.raw, options);
  // 失敗は shim が status failed にできるよう包まずに返す
  return result.ok === false ? result : { result };
}

// operation "normalize_unit" を unit-normalizer.mjs の normalizeUnit に接続する
serveComponent({
  // 入力: inputs.raw と任意の inputs.source。成功時は { result }、失敗時は { ok:false, reason }
  normalize_unit: (inputs) => normalizeUnitOperation(inputs)
});
