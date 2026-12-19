// 依頼文解釈部品の worker。stdio-jsonrpc の要求を serveComponent に渡して処理する。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { interpretQuery } from "./query-interpreter.mjs";

/*
{
  "責務": "query-interpreter 部品の operation（interpret）を実行環境の RPC へ公開する",
  "処理": "operation 名 interpret の要求を受けると、inputs.text を interpretQuery に渡し、解釈結果を manifest の出力キー condition に包んで返す。外部通信・ファイル書込はしない",
  "引数": "serveComponent へ渡す handlers: { interpret: (inputs, request) => outputs }",
  "戻り値": "なし（serveComponent が標準入出力で RPC を処理する）",
  "副作用": "標準入出力を使う。serveComponent 経由で component.initialize と component.invoke に応答する",
  "エラー": "interpretQuery が例外を投げた場合は shim が COMPONENT_ERROR として返す",
  "補足": "解釈できない依頼文は部品側で confidence を low にして返すため、ここでは失敗扱いにしない"
}
*/
serveComponent({
  // 依頼文 text を解釈し、結果を condition として返す
  interpret: (inputs) => {
    const condition = interpretQuery(inputs.text);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return condition.ok === false ? condition : { condition };
  }
});
