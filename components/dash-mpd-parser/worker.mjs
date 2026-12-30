/*
{
  "責務": "DASH MPD の解析を JSON-RPC の operation parse_mpd として公開する",
  "処理": "serveComponent に operation 名 parse_mpd を登録し、parseMpd の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。parse_mpd は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "parseMpd が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする",
  "補足": "入力は mpd（manifest の inputs と一致）。出力は representations"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { parseMpd } from "./dash-mpd-parser.mjs";

serveComponent({
  // 入力: inputs.mpd（DASH MPD の XML 文字列）。出力: representations
  parse_mpd: (inputs) => {
    const parsed = parseMpd(inputs.mpd);
    if (!parsed.ok) return parsed;
    return parsed.value;
  }
});
