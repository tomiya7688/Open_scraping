import { serveComponent } from "../_shared/worker-shim.mjs";
import { summarizeJar } from "./cookie-jar-redactor.mjs";

/*
{
  "責務": "Netscape 形式の cookie jar の要約（値を含まない）を JSON-RPC の operation summarize_jar として公開する",
  "処理": "serveComponent に operation 名 summarize_jar を登録し、summarizeJar の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。summarize_jar は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "summarizeJar が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.jar, inputs.now。出力: cookies, warnings（value は含まない）
  summarize_jar: (inputs) => {
    const summarized = summarizeJar(inputs);
    if (!summarized.ok) return summarized;
    return summarized.value;
  }
});
