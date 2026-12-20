import { serveComponent } from "../_shared/worker-shim.mjs";
import { planChunks } from "./video-chunk-planner.mjs";

/*
{
  "責務": "長時間動画のチャンク計画を JSON-RPC の operation plan_chunks として公開する",
  "処理": "serveComponent に operation 名 plan_chunks を登録し、planChunks の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。plan_chunks は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "planChunks が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.segments, inputs.completed_indexes, inputs.chunk_size_ms。出力: chunks
  plan_chunks: (inputs) => {
    const planned = planChunks(inputs);
    if (!planned.ok) return planned;
    return planned.value;
  }
});
