import { serveComponent } from "../_shared/worker-shim.mjs";
import { extractHydrationStates } from "./hydration-state-extractor.mjs";

/*
{
  "責務": "operation \"extract_hydration_states\" の入力を extractHydrationStates に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.html を extractHydrationStates に渡す",
    "extractHydrationStates が ok:false を返した場合は、code を安定した reason（INVALID_HTML / BODY_TOO_LARGE）にして返す",
    "成功時は states と errors を outputs のキーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ html: HTML 文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason:'INVALID_HTML' か 'BODY_TOO_LARGE' }、成功時は { states, errors }",
  "補足": "html が文字列でない場合のみ失敗にする。個々の状態の解析失敗は errors に入り、operation 全体は成功のままにする"
}
*/
function extractOperation(inputs) {
  const value = extractHydrationStates(inputs.html);
  // extractHydrationStates の reason は説明文のため、shim のエラーコードとして安定した値に置き換える
  if (!value.ok) return { ok: false, reason: value.code === "BODY_TOO_LARGE" ? "BODY_TOO_LARGE" : "INVALID_HTML" };
  return { states: value.states, errors: value.errors };
}

// operation "extract_hydration_states" を hydration-state-extractor.mjs に接続する
serveComponent({
  // 入力: inputs.html。出力: { states, errors } の形で返す
  extract_hydration_states: (inputs) => extractOperation(inputs)
});
