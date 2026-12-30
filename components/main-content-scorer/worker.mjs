/*
{
  "責務": "main-content-scorer を実行環境の stdio JSON-RPC ワーカーとして公開する",
  "処理": "worker-shim の serveComponent に score 操作を登録する。score は scoreBlocks を呼び、結果を manifest の出力キー result に包んで返す。例外は shim が COMPONENT_ERROR として扱う",
  "引数": "なし（起動時に標準入出力で JSON-RPC を受け付ける）",
  "戻り値": "なし（serveComponent の副作用として標準出力に応答を書く）",
  "補足": [
    "score の入力は blocks（必須）と options（任意）。manifest の inputs と一致させる",
    "scoreBlocks は失敗を戻り値の ok:false では返さないため、常に succeeded になる",
    "純粋関数の呼び出しのみを行い、ファイル・通信は行わない"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { scoreBlocks } from "./main-content-scorer.mjs";

serveComponent({
  // score: 簡略化ブロック列を本文とノイズに分け、outputs の result として返す
  score: (inputs) => {
    const result = scoreBlocks(inputs.blocks, inputs.options);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
