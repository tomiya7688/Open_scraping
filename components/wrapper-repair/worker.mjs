/*
{
  "責務": "wrapper-repair の機能を stdio JSON-RPC の operation として公開する worker の起点",
  "処理": "worker-shim の serveComponent に find_best_match と detect_breakage の2つの operation を登録する。各 operation は wrapper-repair.mjs の関数へ tree と fingerprint と minScore を渡し、結果を契約どおり outputs.result に包んで返す。minScore が未指定（undefined）なら DEFAULT_MIN_SCORE（3）を使う。失敗は { ok: false, reason } のまま返し、shim が status failed に変換する",
  "引数": "なし（起動時に stdin/stdout で JSON-RPC を受け付ける）",
  "戻り値": "なし",
  "副作用": {
    "標準入出力": "serveComponent が Content-Length フレームで JSON-RPC の送受信を行う"
  },
  "補足": [
    "minScore は契約の inputs に任意項目（required: false）として渡す。settings による既定値の上書きは後続作業",
    "minScore に数値以外が渡された場合は findBestMatch が TypeError を投げ、shim が COMPONENT_ERROR にする",
    "自動修復は行わず、候補の提示と破損判定のみを行う"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { findBestMatch, detectBreakage, DEFAULT_MIN_SCORE } from "./wrapper-repair.mjs";

/*
{
  "責務": "inputs.minScore を解決する",
  "処理": "undefined なら DEFAULT_MIN_SCORE を返し、それ以外はそのまま返す（数値検査は呼び出し先に任せる）",
  "引数": "inputs: 契約の入力オブジェクト",
  "戻り値": "採用する minScore の値",
  "副作用": "なし"
}
*/
function resolveMinScore(inputs) {
  return inputs.minScore === undefined ? DEFAULT_MIN_SCORE : inputs.minScore;
}

serveComponent({
  /*
  {
    "責務": "find_best_match operation の実行。保存済み fingerprint に最も近いノードを新しい木から探す",
    "処理": "inputs.tree と inputs.fingerprint と解決済みの minScore を findBestMatch に渡す。一致時は結果を outputs.result に包み、不一致時は { ok: false, reason: 'not_found' } をそのまま返して shim に failed を判定させる",
    "引数": "inputs: { tree: 簡易DOM木, fingerprint: 指紋オブジェクト, minScore: 任意の最小スコア（未指定は 3）}",
    "戻り値": "成功: { result: { ok: true, node, path, score } }。不一致: { ok: false, reason: 'not_found' }"
  }
  */
  find_best_match: (inputs) => {
    const result = findBestMatch(inputs.tree, inputs.fingerprint, resolveMinScore(inputs));
    return result.ok === false ? result : { result };
  },

  /*
  {
    "責務": "detect_breakage operation の実行。保存済み fingerprint が新しい木で見つからないか（selector の破損）を判定する",
    "処理": "inputs.tree と inputs.fingerprint と解決済みの minScore を detectBreakage に渡し、得られた判定を outputs.result に包んで返す。判定結果の broken は成功扱いとする",
    "引数": "inputs: { tree: 簡易DOM木, fingerprint: 指紋オブジェクト, minScore: 任意の最小スコア（未指定は 3）}",
    "戻り値": "{ result: { broken: false } } または { result: { broken: true, reason: 'selector_drift' } }"
  }
  */
  detect_breakage: (inputs) => {
    const result = detectBreakage(inputs.tree, inputs.fingerprint, resolveMinScore(inputs));
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  },
});
