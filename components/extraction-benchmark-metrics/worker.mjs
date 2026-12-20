import { serveComponent } from "../_shared/worker-shim.mjs";
import { aggregateBenchmark } from "./extraction-benchmark-metrics.mjs";

/*
{
  "責務": "ベンチマーク単位の集計（aggregate_benchmark）を JSON-RPC の operation として公開する",
  "処理": "serveComponent に operation 名 aggregate_benchmark を登録し、inputs.cases を aggregateBenchmark へ渡して戻り値を summary に詰める",
  "引数": "serveComponent の handlers。aggregate_benchmark は (inputs) => { summary } または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "aggregateBenchmark が例外を投げた場合、shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.cases（[{ case_id, precision, recall, f1, tokens? }]）。出力: { summary }
  aggregate_benchmark: (inputs) => {
    const summary = aggregateBenchmark(inputs.cases);
    // 失敗（ok:false）はそのまま返し、shim が reason をエラーコードにして failed にする
    return summary.ok === false ? summary : { summary };
  }
});
