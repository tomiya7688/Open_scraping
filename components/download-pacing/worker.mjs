/*
{
  "責務": "download-pacing を stdio JSON-RPC の部品として公開する",
  "処理": "worker-shim の serveComponent に next_allowed_at と record_request を登録し、入力を各関数へ渡す。結果は outputs.result に入れ、入力不正は ok:false の reason を失敗として返す",
  "補足": "時計の値は呼び出し側が inputs で渡す。この部品内では Date.now を使わない"
}
*/
import { serveComponent } from "../_shared/worker-shim.mjs";
import { nextAllowedAt, recordRequest } from "./download-pacing.mjs";

serveComponent({
  /*
  {
    "責務": "同一ホストへの次回許可時刻を計算する",
    "引数": "inputs: { host, lastRequestAt（省略可）, minIntervalMs, nowMs }",
    "戻り値": "成功時 { result: { ok: true, allowedAt, waitMs } }。入力不正時は { ok: false, reason }",
    "副作用": "なし"
  }
  */
  next_allowed_at: (inputs) => {
    const result = nextAllowedAt(inputs);
    return result.ok === false ? result : { result };
  },
  /*
  {
    "責務": "取得記録の配列へ1件追加した新しい配列を返す",
    "引数": "inputs: { log: 既存の記録配列, entry: { url, requestedAt, status } }",
    "戻り値": "成功時 { result: { ok: true, log } }。入力不正時は { ok: false, reason }",
    "副作用": "なし（入力の配列は変更しない）"
  }
  */
  record_request: (inputs) => {
    const result = recordRequest(inputs.log, inputs.entry);
    return result.ok === false ? result : { result };
  },
});
