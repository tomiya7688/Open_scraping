import { serveComponent } from "../_shared/worker-shim.mjs";
import { readMhtml } from "./mhtml-reader.mjs";

/*
{
  "責務": "operation \"read_mhtml\" の入力 text を readMhtml に渡し、解析したパートの配列を result として返す",
  "処理": [
    "readMhtml で全文を解析する",
    "失敗（{ ok:false, reason }）ならそのまま返し、shim が reason をエラーコードにする",
    "成功なら parts キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ text: MHTML の全文（文字列） }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗は { ok:false, reason }、成功時は { parts: [...] }",
  "補足": "operation の出力契約は parts のみとする"
}
*/
function readOperation(inputs) {
  const result = readMhtml(inputs.text);
  if (result.ok === false) return result;
  return { parts: result.parts };
}

// operation "read_mhtml" を readOperation に接続する
serveComponent({
  read_mhtml: readOperation
});
