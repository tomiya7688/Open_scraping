import { serveComponent } from "../_shared/worker-shim.mjs";
import { extractMicrodata } from "./microdata-extractor.mjs";

/*
{
  "責務": "operation \"extract_microdata\" の入力 html を extractMicrodata に渡し、items と truncated を返す",
  "処理": [
    "inputs.html が文字列でなければ INVALID_INPUT を返す",
    "extractMicrodata が ok:false を返した時は、その reason をそのまま返す",
    "成功時は items と truncated を出力として返す"
  ],
  "引数": {
    "inputs": "{ html: HTML 文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }、成功時は { items, truncated }",
  "補足": "出力契約は items と truncated のみとする"
}
*/
function extractOperation(inputs) {
  if (typeof inputs.html !== "string") return { ok: false, reason: "INVALID_INPUT" };
  const value = extractMicrodata(inputs.html);
  if (!value.ok) return { ok: false, reason: value.reason };
  return { items: value.items, truncated: value.truncated };
}

// operation "extract_microdata" を extractOperation に接続する
serveComponent({
  extract_microdata: extractOperation
});
