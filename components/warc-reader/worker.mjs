import { serveComponent } from "../_shared/worker-shim.mjs";
import { readWarc } from "./warc-reader.mjs";

/*
{
  "責務": "operation \"read_warc\" の入力を readWarc に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.data_base64 を readWarc に渡す",
    "readWarc が ok:false を返した場合は、その reason をそのまま失敗理由として返す",
    "成功時は records を outputs の records キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ data_base64: 解凍済み WARC の base64 文字列 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason }、成功時は { records }",
  "補足": "reason は readWarc が返す安定したコード（GZIP_NOT_SUPPORTED など）をそのまま使う"
}
*/
function readWarcOperation(inputs) {
  const value = readWarc(inputs.data_base64);
  if (!value.ok) return { ok: false, reason: value.reason };
  return { records: value.records };
}

// operation "read_warc" を warc-reader.mjs の readWarc に接続する
serveComponent({
  // 入力: inputs.data_base64。出力: { records } の形で返す
  read_warc: (inputs) => readWarcOperation(inputs)
});
