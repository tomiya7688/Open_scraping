import { serveComponent } from "../_shared/worker-shim.mjs";
import { validateProfile } from "./profile-validator.mjs";

/*
{
  "責務": "プロファイル検証を JSON-RPC の operation validate_profile として公開する",
  "処理": "serveComponent に operation 名 validate_profile を登録し、validateProfile の成功時は value を outputs に詰め、失敗時はその reason を返す",
  "引数": "serveComponent の handlers。validate_profile は (inputs) => outputs または { ok: false, reason } の形",
  "戻り値": "なし（標準入出力で JSON-RPC を処理する）",
  "副作用": "標準入出力を使って component.initialize / component.invoke に応答する",
  "エラー": "validateProfile が例外を投げた場合は shim が COMPONENT_ERROR の failed 結果にする"
}
*/
serveComponent({
  // 入力: inputs.profile, inputs.catalog。出力: valid, unknown_component_ids, unknown_operations, duplicate_component_ids
  validate_profile: (inputs) => {
    const checked = validateProfile(inputs);
    if (!checked.ok) return checked;
    return checked.value;
  }
});
