/*
{
  "責務": "media-manifest を実行環境の stdio JSON-RPC ワーカーとして公開する",
  "処理": "worker-shim の serveComponent に parse_hls と parse_dash を登録する。解析結果が成功なら outputs の result に包み、ok:false の結果はそのまま返して shim に failed として扱わせる",
  "引数": "なし（起動時に標準入出力で JSON-RPC を受け付ける）",
  "戻り値": "なし（serveComponent の副作用として標準出力に応答を書く）",
  "補足": [
    "parse_hls の入力は text、parse_dash の入力は xml_text（manifest の inputs と一致）",
    "encrypted や invalid_manifest は ok:false の reason として failed の error.code になる",
    "DRMの回避は行わない。解析のみを行い、通信・ファイル書込は行わない"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseHls, parseDashRepresentations } from "./media-manifest.mjs";

/*
{
  "責務": "解析結果を worker の応答形式に変換する",
  "処理": "ok:false の結果はそのまま返し、shim が failed として扱えるようにする。それ以外は outputs の result に包む",
  "引数": "r: parseHls または parseDashRepresentations の戻り値",
  "戻り値": "失敗時は r そのもの、成功時は { result: r }"
}
*/
function toOutputs(r) {
  return r && r.ok === false ? r : { result: r };
}

serveComponent({
  // parse_hls: 取得済みHLSテキストを解析する
  parse_hls: (inputs) => toOutputs(parseHls(inputs.text)),
  // parse_dash: 取得済みDASH（MPD）テキストを解析する
  parse_dash: (inputs) => toOutputs(parseDashRepresentations(inputs.xml_text))
});
