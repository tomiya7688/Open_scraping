/*
{
  "責務": "wrapper-repair の機能を stdio JSON-RPC の operation として公開する worker の起点",
  "処理": "worker-shim の serveComponent に find_best_match と detect_breakage の2つの operation を登録する。各 operation は wrapper-repair.mjs の関数へ tree と fingerprint を渡し、結果を契約どおり outputs.result に包んで返す。失敗は { ok: false, reason } のまま返し、shim が status failed に変換する",
  "引数": "なし（起動時に stdin/stdout で JSON-RPC を受け付ける）",
  "戻り値": "なし",
  "副作用": {
    "標準入出力": "serveComponent が Content-Length フレームで JSON-RPC の送受信を行う"
  },
  "補足": [
    "minScore は契約の inputs に含めていないため、既定値 DEFAULT_MIN_SCORE（3）を使う。settings による上書きは後続作業",
    "自動修復は行わず、候補の提示と破損判定のみを行う"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { findBestMatch, detectBreakage } from "./wrapper-repair.mjs";

serveComponent({
  /*
  {
    "責務": "find_best_match operation の実行。保存済み fingerprint に最も近いノードを新しい木から探す",
    "処理": "inputs.tree と inputs.fingerprint を findBestMatch に渡す。一致時は結果を outputs.result に包み、不一致時は { ok: false, reason: 'not_found' } をそのまま返して shim に failed を判定させる",
    "引数": "inputs: { tree: 簡易DOM木, fingerprint: 指紋オブジェクト }",
    "戻り値": "成功: { result: { ok: true, node, path, score } }。不一致: { ok: false, reason: 'not_found' }"
  }
  */
  find_best_match: (inputs) => {
    const result = findBestMatch(inputs.tree, inputs.fingerprint);
    return result.ok === false ? result : { result };
  },

  /*
  {
    "責務": "detect_breakage operation の実行。保存済み fingerprint が新しい木で見つからないか（selector の破損）を判定する",
    "処理": "inputs.tree と inputs.fingerprint を detectBreakage に渡し、得られた判定を outputs.result に包んで返す。判定結果の broken は成功扱いとする",
    "引数": "inputs: { tree: 簡易DOM木, fingerprint: 指紋オブジェクト }",
    "戻り値": "{ result: { broken: false } } または { result: { broken: true, reason: 'selector_drift' } }"
  }
  */
  detect_breakage: (inputs) => {
    const result = detectBreakage(inputs.tree, inputs.fingerprint);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  },
});
