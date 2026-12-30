// サイト内検索設定部品の worker。stdio-jsonrpc の要求を serveComponent に渡して処理する。
import { serveComponent } from "../_shared/worker-shim.mjs";
import { normalizeSiteConfigs } from "./site-search-config.mjs";

/*
{
  "責務": "site-search-config 部品の operation（normalize）を実行環境の RPC へ公開する",
  "処理": "operation 名 normalize の要求を受けると、inputs.entries を normalizeSiteConfigs に渡し、検証結果を manifest の出力キー result に包んで返す。外部通信・ファイル書込はしない",
  "引数": "serveComponent へ渡す handlers: { normalize: (inputs, request) => outputs }",
  "戻り値": "なし（serveComponent が標準入出力で RPC を処理する）",
  "副作用": "標準入出力を使う。serveComponent 経由で component.initialize と component.invoke に応答する",
  "エラー": "normalizeSiteConfigs が例外を投げた場合は shim が COMPONENT_ERROR として返す",
  "補足": "設定の違反は { ok: false, errors } として result に含めるため、部品の status は succeeded になる"
}
*/
serveComponent({
  // 設定配列 entries を検証・正規化し、結果を result として返す
  normalize: (inputs) => {
    const result = normalizeSiteConfigs(inputs.entries);
    // 失敗（ok:false）はそのまま返し、shim が failed にする
    return result.ok === false ? result : { result };
  }
});
