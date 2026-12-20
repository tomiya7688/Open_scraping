import { serveComponent } from "../_shared/worker-shim.mjs";
import { normalize_responses } from "./network-response-normalizer.mjs";

/*
{
  "責務": "operation \"normalize_responses\" の入力を normalize_responses に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.records を normalize_responses に渡す",
    "normalize_responses が ok:false を返した場合は、shim が failed にできるよう reason を返す",
    "成功時は responses と excluded を outputs のキーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ records: 応答記録の配列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason:'INVALID_RECORDS' }、成功時は { responses, excluded }",
  "補足": "個々の応答の失敗は excluded に入り、operation 全体は成功のままにする"
}
*/
function normalizeOperation(inputs) {
  const value = normalize_responses(inputs.records);
  if (!value.ok) return { ok: false, reason: value.reason };
  return { responses: value.responses, excluded: value.excluded };
}

// operation "normalize_responses" を network-response-normalizer.mjs に接続する
serveComponent({
  // 入力: inputs.records。出力: { responses, excluded } の形で返す
  normalize_responses: (inputs) => normalizeOperation(inputs)
});
