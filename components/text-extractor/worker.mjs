import { serveComponent } from "../_shared/worker-shim.mjs";
import { extractText } from "./text-extractor.mjs";

/*
{
  "責務": "描画・取得済みの HTML から本文のブロックを取り出す operation extract_text を JSON-RPC として公開する",
  "処理": [
    "serveComponent に operation 名 extract_text を登録する",
    "extractText の成功時は value（blocks）を outputs にする",
    "失敗時は extractText の reason をそのまま返し、shim が failed の結果にする"
  ],
  "引数": "serveComponent の handlers。extract_text は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "extractText が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.html。出力: blocks（{ text, path, offset } の配列）
  extract_text: (inputs) => {
    const extracted = extractText(inputs);
    if (!extracted.ok) return extracted;
    return extracted.value;
  }
});
