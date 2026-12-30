import { serveComponent } from "../_shared/worker-shim.mjs";
import { projectRecords } from "./record-projector.mjs";

/*
{
  "責務": "operation \"project_records\" の入力を projectRecords に渡し、outputs の形へ変換する",
  "処理": [
    "inputs.records と inputs.ids を projectRecords に渡す",
    "失敗（ok:false）はそのまま返し、shim が failed にする",
    "成功時は selected と missing を outputs の形で返す"
  ],
  "引数": { "inputs": "{ records: 項目の配列, ids: ID の配列 }" },
  "戻り値": "失敗時 { ok:false, reason }、成功時 { selected, missing }"
}
*/
function projectOperation(inputs) {
  const result = projectRecords(inputs.records, inputs.ids);
  if (!result.ok) return { ok: false, reason: result.reason };
  return { selected: result.selected, missing: result.missing };
}

// operation "project_records" を接続する
serveComponent({ project_records: (inputs) => projectOperation(inputs) });
