import { serveComponent } from "../_shared/worker-shim.mjs";
import { readMp4Metadata } from "./mp4-metadata.mjs";

/*
{
  "責務": "JSON-RPC の入力（data_base64 文字列）を Uint8Array に変換する",
  "処理": [
    "文字列でなければ missing_data_base64 の失敗を返す",
    "標準的な base64（パディング込み、空白なし）の形式か確認する",
    "形式が正しければ Uint8Array にする"
  ],
  "引数": { "text": "JSON 由来の base64 文字列" },
  "戻り値": { "ok": "成功なら true", "bytes": "Uint8Array", "reason": "失敗時の理由" },
  "エラー": {
    "missing_data_base64": "文字列ではない",
    "invalid_base64": "base64 の文字種または長さが不正"
  },
  "補足": [ "Buffer.from の黙殺動作を避けるため、形式を先に厳密に検査する" ]
}
*/
function decodeBase64Input(text) {
  if (typeof text !== "string") return { ok: false, reason: "missing_data_base64" };
  // 4 文字単位で、末尾に 0〜2 個のパディングだけを許す
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) {
    return { ok: false, reason: "invalid_base64" };
  }
  return { ok: true, bytes: new Uint8Array(Buffer.from(text, "base64")) };
}

// operation "read_mp4_metadata" を readMp4Metadata に接続する。出力は { metadata }
serveComponent({
  /*
  {
    "責務": "read_mp4_metadata の入力を復号し、MP4 のメタデータを metadata として返す",
    "処理": [ "data_base64 を検査して Uint8Array にする", "readMp4Metadata を呼ぶ", "成功時は metadata を返す" ],
    "引数": { "inputs": "{ data_base64: base64 文字列 }" },
    "戻り値": { "metadata": "{ brands, duration_seconds, tracks }。失敗時は { ok: false, reason }" }
  }
  */
  read_mp4_metadata: (inputs) => {
    const input = decodeBase64Input(inputs.data_base64);
    if (!input.ok) return input;
    const parsed = readMp4Metadata(input.bytes);
    if (!parsed.ok) return parsed;
    return { metadata: parsed.metadata };
  }
});
