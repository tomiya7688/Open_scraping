import { serveComponent } from "../_shared/worker-shim.mjs";
import { normalizeCell } from "./numeric-normalizer.mjs";

/*
{
  "責務": "operation \"normalize\" の入力を normalizeCell に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.raw を normalizeCell の raw に渡す",
    "inputs.source が指定されていれば options.source として渡す。省略時は options を空にして出典を結果に含めない",
    "normalizeCell の結果（ok / reason を含む）を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ raw: セルの値, source?: 出典 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "{ result: normalizeCell の結果オブジェクト }。shim の失敗扱いを避けるため、ok:false の結果も succeeded の outputs に入れる",
  "補足": "ambiguous や not_string は operation の失敗ではなく、解釈できなかったという正規化結果として扱う"
}
*/
function normalizeOperation(inputs) {
  const options = inputs.source !== undefined ? { source: inputs.source } : {};
  return { result: normalizeCell(inputs.raw, options) };
}

// operation "normalize" を numeric-normalizer.mjs の normalizeCell に接続する
serveComponent({
  // 入力: inputs.raw と任意の inputs.source。出力: { result } の形で返す
  normalize: (inputs) => normalizeOperation(inputs)
});
