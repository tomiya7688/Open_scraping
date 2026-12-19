// 品質レポート部品の worker。stdio-jsonrpc の要求を serveComponent に渡して処理する。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { buildQualityReport } from "./quality-report.mjs";

/*
{
  "責務": "quality-report 部品の operation（build）を実行環境の RPC へ公開する",
  "処理": "operation 名 build の要求を受けると、inputs を buildQualityReport に渡し、結果を manifest の出力キー result に包んで返す。外部通信・ファイル書込はしない",
  "引数": "serveComponent へ渡す handlers: { build: (inputs, request) => outputs }",
  "戻り値": "なし（serveComponent が標準入出力で RPC を処理する）",
  "副作用": "標準入出力を使う。serveComponent 経由で component.initialize と component.invoke に応答する",
  "エラー": "buildQualityReport が例外を投げた場合は shim が COMPONENT_ERROR として返す",
  "補足": "戻り値の ok は集計結果の一部であり、部品の失敗ではないため result に包んで succeeded とする"
}
*/
serveComponent({
  // 入力 { items, requiredFields } を集計し、結果を result として返す
  build: (inputs) => {
    const result = buildQualityReport(inputs);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
