import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseCdxResponse } from "./cdx-response-parser.mjs";

/*
{
  "責務": "operation \"parse_cdx\" の入力 body を parseCdxResponse に渡し、得られた record の配列を result として返す",
  "処理": [
    "inputs.body が文字列でなければ INVALID_INPUT を返す",
    "文字列なら parseCdxResponse で解析する",
    "invalid_input と malformed_row の失敗は { ok:false, reason } としてそのまま返す（shim が failed にする）",
    "empty は行が無い正常な応答のため、result を空の配列として成功させる",
    "成功時は records を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ body: CDX の JSON 配列応答の文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "invalid_input・malformed_row・入力不正は { ok:false, reason }、empty は { result: [] }、成功時は { result: [ record ] }",
  "補足": [
    "operation の出力契約は result のみとする",
    "壊れた応答を成功として通さないため、malformed_row は failed にする",
    "empty は行が無い正常な応答のため、成功として空の result を返す",
    "malformed_row で落ちた行の情報は出力に含めない（未決事項として報告する）"
  ]
}
*/
function parseOperation(inputs) {
  if (typeof inputs.body !== "string") return { ok: false, reason: "INVALID_INPUT" };
  const parsed = parseCdxResponse({ body: inputs.body });
  if (!parsed.ok) {
    // empty は行が無い正常な応答として空の結果を返す。それ以外（invalid_input・malformed_row）は失敗にする
    if (parsed.reason === "empty") return { result: [] };
    return { ok: false, reason: parsed.reason };
  }
  return { result: parsed.records };
}

// operation "parse_cdx" を parseOperation に接続する
serveComponent({
  parse_cdx: parseOperation
});
