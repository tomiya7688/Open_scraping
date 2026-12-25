import { serveComponent } from "../_shared/worker-shim.mjs";
import { computeFieldAccuracyMetrics } from "./field-accuracy-metrics.mjs";

/*
{
  "責務": "品質レポートの指標計算を JSON-RPC の operation compute として公開する",
  "処理": "serveComponent に operation 名 compute を登録し、inputs を computeFieldAccuracyMetrics へ渡す。不正入力の { ok: false, reason } はそのまま返し、shim が failed にする。成功時は戻り値を result に詰める",
  "引数": "serveComponent の handlers。compute は (inputs) => { result } または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "不正入力は reason が invalid_input の failed 結果になる"
}
*/
serveComponent({
  // 入力: inputs（gold・output・key・provenance_issues）。出力: { result: 指標の集計 }
  compute: (inputs) => {
    const result = computeFieldAccuracyMetrics(inputs);
    return result.ok === false ? result : { result };
  }
});
