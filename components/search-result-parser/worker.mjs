import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseSearchResults } from "./search-result-parser.mjs";

/*
{
  "責務": "operation \"parse_results\" の入力を parseSearchResults に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.engine と inputs.html を parseSearchResults に渡す",
    "parseSearchResults が ok:false を返した場合は、shim が failed にできるよう reason をそのまま返す",
    "成功時は results と warnings を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ engine: 検索エンジン名, html: 検索結果 HTML 文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }（UNKNOWN_ENGINE / INVALID_HTML）、成功時は { result: { results, warnings } }",
  "補足": "個々の結果の除外は失敗にせず、結果の件数に反映する"
}
*/
function parseResultsOperation(inputs) {
  const value = parseSearchResults(inputs.engine, inputs.html);
  if (!value.ok) return { ok: false, reason: value.reason };
  return { result: { results: value.results, warnings: value.warnings } };
}

// operation "parse_results" を search-result-parser.mjs の parseSearchResults に接続する
serveComponent({
  // 入力: inputs.engine, inputs.html。出力: { result: { results, warnings } } の形で返す
  parse_results: (inputs) => parseResultsOperation(inputs)
});
