/*
{
  "責務": "acquisition-router の機能を stdio JSON-RPC の operation として公開する worker の起点",
  "処理": "worker-shim の serveComponent に plan と normalize_failure の2つの operation を登録する。各 operation は acquisition-router.mjs の関数へ inputs を渡し、結果を契約どおり outputs.result に包んで返す。失敗は { ok: false, reason } のまま返し、shim が status failed に変換する",
  "引数": "なし（起動時に stdin/stdout で JSON-RPC を受け付ける）",
  "戻り値": "なし",
  "副作用": {
    "標準入出力": "serveComponent が Content-Length フレームで JSON-RPC の送受信を行う"
  },
  "補足": [
    "経路の実行や通信は行わない。経路の選択と失敗理由の正規化のみを行う"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { planAcquisition, normalizeFailure } from "./acquisition-router.mjs";

serveComponent({
  /*
  {
    "責務": "plan operation の実行。要求 capability を満たす取得経路の実行順序を決める",
    "処理": "inputs の routes・required・failed を planAcquisition に渡す。候補がある時は結果を outputs.result に包み、候補が無い時は { ok: false, reason: 'no_capable_route' } をそのまま返して shim に failed を判定させる",
    "引数": "inputs: { routes: 経路の配列, required: capability の配列, failed?: 失敗済み経路 id の配列 }",
    "戻り値": "成功: { result: { ok: true, order: [id...] } }。候補なし: { ok: false, reason: 'no_capable_route' }"
  }
  */
  plan: (inputs) => {
    const result = planAcquisition(inputs);
    return result.ok === false ? result : { result };
  },

  /*
  {
    "責務": "normalize_failure operation の実行。取得失敗の原因を統一された code と retryable に変換する",
    "処理": "inputs.raw を normalizeFailure に渡し、得られた { code, retryable } を outputs.result に包んで返す",
    "引数": "inputs: { raw: HTTP ステータス、エラー文字列、またはエラーオブジェクト }",
    "戻り値": "{ result: { code, retryable } }"
  }
  */
  normalize_failure: (inputs) => {
    const result = normalizeFailure(inputs.raw);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  },
});
