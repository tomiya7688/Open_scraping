import { serveComponent } from "../_shared/worker-shim.mjs";
import { bytesToRecords, extractKeptIds, recordsToQualityItems } from "./flow-item-bridge.mjs";

/*
{
  "責務": "純粋関数の結果（ok/reason）を operation の outputs の形に整える",
  "処理": "失敗はそのまま { ok:false, reason } で返し、成功は outputKey の名前で値を返す",
  "引数": { "result": "変換関数の戻り値", "outputKey": "結果を入れる出力ポート名", "valueKey": "result 内の値のキー" },
  "戻り値": "失敗時 { ok:false, reason }、成功時 { [outputKey]: 値 }"
}
*/
function toOutputs(result, outputKey, valueKey) {
  if (!result.ok) return { ok: false, reason: result.reason };
  return { [outputKey]: result[valueKey] };
}

// 3つの operation を接続する
serveComponent({
  bytes_to_records: (inputs) => toOutputs(bytesToRecords(inputs.items), "records", "records"),
  extract_kept_ids: (inputs) => toOutputs(extractKeptIds(inputs.result), "ids", "ids"),
  records_to_quality_items: (inputs) => toOutputs(recordsToQualityItems(inputs.records), "items", "items")
});
