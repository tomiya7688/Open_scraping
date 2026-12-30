// 画像類似度マッチャーの worker 起動点。stdio JSON-RPC で受けた要求を image-similarity-matcher.mjs に渡す。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { matchSimilarImages } from "./image-similarity-matcher.mjs";

/*
{
  "責務": "画像類似度マッチャーの operation（match）を worker-shim に登録する",
  "処理": "match の入力 images・threshold・hashBits を matchSimilarImages に渡す。成功時は ok を除き、manifest の outputs（groups）を直接返す。失敗（ok:false）はそのまま返し、shim が reason を error.code にして failed にする",
  "引数": "serveComponent への handlers。キーは manifest の operation 名と一致させる",
  "戻り値": "なし（serveComponent が標準入出力で要求を処理する）"
}
*/
serveComponent({
  match: (inputs) => {
    const result = matchSimilarImages({
      images: inputs.images,
      threshold: inputs.threshold,
      hashBits: inputs.hashBits,
    });
    if (result.ok === false) return result;
    // ok を除いて manifest の outputs キーに合わせる
    const { ok: _ok, ...outputs } = result;
    return outputs;
  },
});
