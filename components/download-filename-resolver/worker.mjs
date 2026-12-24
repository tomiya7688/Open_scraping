import { serveComponent } from "../_shared/worker-shim.mjs";
import { resolveDownloadFilename } from "./download-filename-resolver.mjs";

/*
{
  "責務": "operation \"resolve_filename\" の入力を resolveDownloadFilename に渡し、安全な保存ファイル名を filename として返す",
  "処理": [
    "inputs をそのまま resolveDownloadFilename に渡す",
    "戻り値の文字列を filename キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ contentDisposition?: string, url?: string, contentType?: string, fallback?: string }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "成功時は { filename }。resolveDownloadFilename は例外を投げず、常に文字列を返す",
  "補足": "不正な入力は空の候補として扱われ、download の既定値になる。operation の出力契約は filename のみとする"
}
*/
function resolveOperation(inputs) {
  return { filename: resolveDownloadFilename(inputs) };
}

// operation "resolve_filename" を resolveOperation に接続する
serveComponent({
  resolve_filename: resolveOperation
});
