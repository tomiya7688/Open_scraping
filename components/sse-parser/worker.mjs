import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseSse } from "./sse-parser.mjs";

/*
{
  "責務": "operation \"parse_sse\" の入力 text を parseSse に渡し、確定したイベントの配列を result として返す",
  "処理": [
    "inputs.text が文字列でなければ INVALID_INPUT を返す",
    "文字列なら parseSse で全文を解析する",
    "結果を events キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ text: text/event-stream の全文（文字列） }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "不正な入力は { ok:false, reason }、成功時は { events: [{ event, data, id }] }",
  "補足": "retry は出力に含めない。operation の出力契約は events のみとする"
}
*/
function parseOperation(inputs) {
  if (typeof inputs.text !== "string") return { ok: false, reason: "INVALID_INPUT" };
  return { events: parseSse(inputs.text) };
}

// operation "parse_sse" を parseOperation に接続する
serveComponent({
  parse_sse: parseOperation
});
