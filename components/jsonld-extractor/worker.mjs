import { serveComponent } from "../_shared/worker-shim.mjs";
import { extractJsonLd } from "./jsonld-extractor.mjs";

/*
{
  "責務": "operation \"extract\" の入力を extractJsonLd に渡し、結果を outputs の形へ変換する",
  "処理": [
    "inputs.html を extractJsonLd に渡す。maxBlockBytes は省略可能で、未指定なら extractJsonLd の既定値を使う",
    "extractJsonLd が ok:false を返した場合は、shim が failed にできるよう reason を安定したコードに置き換えて返す",
    "成功時は items と errors を result キーの下に入れて返す"
  ],
  "引数": {
    "inputs": "{ html: HTML 文字列, maxBlockBytes?: 1ブロックの上限バイト数 }",
    "request": "component.invoke の request（shim が渡すが本処理では使わない）"
  },
  "戻り値": "失敗時は { ok:false, reason:'INVALID_HTML' }、成功時は { result: { items, errors } }",
  "補足": "html が文字列でない場合のみ失敗にする。個々の JSON-LD ブロックの解析失敗は errors に入り、operation 全体は成功のままにする"
}
*/
function extractOperation(inputs) {
  const value = extractJsonLd(inputs.html, { maxBlockBytes: inputs.maxBlockBytes });
  // extractJsonLd の reason は説明文のため、shim のエラーコードとして安定した値に置き換える
  if (!value.ok) return { ok: false, reason: "INVALID_HTML" };
  return { result: { items: value.items, errors: value.errors } };
}

// operation "extract" を jsonld-extractor.mjs の extractJsonLd に接続する
serveComponent({
  // 入力: inputs.html。出力: { result: { items, errors } } の形で返す
  extract: (inputs) => extractOperation(inputs)
});
