/*
{
  "責務": "output-writer を実行環境の stdio JSON-RPC ワーカーとして公開する",
  "処理": "worker-shim の serveComponent に render 操作を登録する。renderOutput の成功結果は text を持つ outputs の result に包み、ok:false の結果はそのまま返して shim に failed として扱わせる",
  "引数": "なし（起動時に標準入出力で JSON-RPC を受け付ける）",
  "戻り値": "なし（serveComponent の副作用として標準出力に応答を書く）",
  "補足": [
    "render の入力は format と records（manifest の inputs と一致）",
    "unsupported_format や invalid_record などは ok:false の reason として failed の error.code になる",
    "文字列生成のみを行い、ファイル書込・ZIP化は行わない"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { renderOutput } from "./output-writer.mjs";

serveComponent({
  // render: レコードを指定形式の文字列に変換し、outputs の result（{text}）として返す
  render: (inputs) => {
    const r = renderOutput(inputs.format, inputs.records);
    // 失敗（ok:false）はそのまま返し、shim が failed として扱えるようにする
    return r.ok ? { result: { text: r.text } } : r;
  }
});
