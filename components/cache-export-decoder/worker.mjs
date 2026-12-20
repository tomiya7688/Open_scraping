import { serveComponent } from "../_shared/worker-shim.mjs";
import { decodeEntries } from "./cache-export-decoder.mjs";

/*
{
  "責務": "キャッシュ書き出しの decode_entries を JSON-RPC の operation として公開する",
  "処理": "serveComponent に operation 名 decode_entries を登録し、decodeEntries の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。decode_entries は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "decodeEntries が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.entries。出力: entries（url・status・content_type・size_bytes の一覧）, warnings
  decode_entries: (inputs) => {
    const decoded = decodeEntries(inputs);
    if (!decoded.ok) return decoded;
    return decoded.value;
  }
});
