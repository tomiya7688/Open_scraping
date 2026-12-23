import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseHlsPlaylist } from "./hls-playlist-parser.mjs";

/*
{
  "責務": { "parse_hls": "operation \"parse_hls\" の入力 text を parseHlsPlaylist に渡し、解析結果を返す" },
  "処理": [
    "parseHlsPlaylist で text を解析する（文字列でない時の判定も含む）",
    "失敗時は { ok:false, reason } をそのまま返す",
    "成功時は playlist の中身（variants、または segments・target_duration・endlist）を返す"
  ],
  "引数": {
    "inputs": "{ text: m3u8 の全文（文字列） }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }、成功時は { variants } または { segments, target_duration, endlist }",
  "補足": "出力契約は各ポートの値を直接載せる形とし、ok は含めない"
}
*/
function parseOperation(inputs) {
  const result = parseHlsPlaylist(inputs.text);
  if (!result.ok) return { ok: false, reason: result.reason };
  return result.playlist;
}

// operation "parse_hls" を parseOperation に接続する
serveComponent({
  parse_hls: parseOperation
});
