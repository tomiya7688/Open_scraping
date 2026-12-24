import { serveComponent } from "../_shared/worker-shim.mjs";
import { matchWrapperFingerprint } from "./wrapper-fingerprint-matcher.mjs";

/*
{
  "責務": "operation \"match_fingerprint\" の入力を matchWrapperFingerprint に渡し、最良候補の結果を result として返す",
  "処理": [
    "inputs を matchWrapperFingerprint に渡す",
    "invalid_input だけは失敗結果としてそのまま返す",
    "それ以外（一致・不一致・候補なし）は結果を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ fingerprints: 指紋の配列（1件以上）, candidates: 候補要素の配列, minScore?: 0〜1の数 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "入力が不正なら { ok:false, reason:'invalid_input' }、それ以外は { result }",
  "補足": [
    "no_match と no_candidates は失敗にせず result に入れる。呼び出し側が scores を使えるようにするため",
    "operation の出力契約は result のみとする"
  ]
}
*/
function matchOperation(inputs) {
  const result = matchWrapperFingerprint(inputs);
  if (result.ok === false && result.reason === "invalid_input") return result;
  return { result };
}

// operation "match_fingerprint" を matchOperation に接続する
serveComponent({
  match_fingerprint: matchOperation
});
