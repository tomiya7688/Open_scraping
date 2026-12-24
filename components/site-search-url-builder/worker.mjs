import { serveComponent } from "../_shared/worker-shim.mjs";
import { buildSiteSearchUrl } from "./site-search-url-builder.mjs";

/*
{
  "責務": "operation \"build_url\" の入力を buildSiteSearchUrl に渡し、組み立てた検索URLを result として返す",
  "処理": [
    "inputs を buildSiteSearchUrl に渡す",
    "失敗結果（invalid_input・unsafe_scheme・empty_query・reserved_param）はそのまま返す",
    "成功時は { ok:true, url } を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ baseUrl, queryParam, query, extraParams?, page?, pageParam? }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }、成功時は { result: { ok:true, url } }",
  "補足": "operation の出力契約は result のみとする"
}
*/
function buildUrlOperation(inputs) {
  const result = buildSiteSearchUrl(inputs);
  if (result.ok === false) return result;
  return { result };
}

// operation "build_url" を buildUrlOperation に接続する
serveComponent({
  build_url: buildUrlOperation
});
