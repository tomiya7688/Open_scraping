/*
{
  "責務": "table-normalizer の機能を stdio JSON-RPC の operation として公開する worker の起点",
  "処理": "worker-shim の serveComponent に classify と normalize の2つの operation を登録する。各 operation は table-normalizer.mjs の純粋関数へ inputs を渡し、結果を契約どおり outputs.result に包んで返す。失敗は { ok: false, reason } のまま返し、shim が status failed に変換する",
  "引数": "なし（起動時に stdin/stdout で JSON-RPC を受け付ける）",
  "戻り値": "なし",
  "副作用": {
    "標準入出力": "serveComponent が Content-Length フレームで JSON-RPC の送受信を行う"
  },
  "補足": [
    "HTML は解析しない。rows（string[][]）だけを扱う",
    "headerRow は省略可能で、省略時は normalizeTable の既定値（0）が使われる"
  ]
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { classifyTable, normalizeTable } from "./table-normalizer.mjs";

serveComponent({
  /*
  {
    "責務": "classify operation の実行。表を data・layout・empty に分類する",
    "処理": "inputs.rows を classifyTable に渡し、得られた { kind, reason } を outputs.result に包んで返す",
    "引数": "inputs: { rows: string[][] }",
    "戻り値": "{ result: { kind, reason } }"
  }
  */
  classify: (inputs) => {
    const result = classifyTable(inputs.rows);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  },

  /*
  {
    "責務": "normalize operation の実行。表をヘッダ付きのレコード配列へ正規化する",
    "処理": "inputs.rows と inputs.headerRow（省略時は undefined）を normalizeTable に渡す。成功時は結果を outputs.result に包み、失敗時は { ok: false, reason } をそのまま返して shim に failed を判定させる",
    "引数": "inputs: { rows: string[][], headerRow?: integer }",
    "戻り値": "成功: { result: { ok: true, header, records } }。失敗: { ok: false, reason }"
  }
  */
  normalize: (inputs) => {
    const result = normalizeTable(inputs.rows, { headerRow: inputs.headerRow });
    // 失敗結果は shim が status failed に変換できるよう、包まずにそのまま返す
    return result.ok === false ? result : { result };
  },
});
