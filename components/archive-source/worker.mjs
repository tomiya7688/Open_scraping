import { serveComponent } from "../_shared/worker-shim.mjs";
import { buildWaybackUrl, selectClosestSnapshot } from "./archive-source.mjs";

// 各 operation を archive-source.mjs の純粋関数に接続する。
// 失敗（ok:false）はそのまま返し、shim が failed にする。
serveComponent({
  /*
  {
    "責務": "build_url の入力（original_url, timestamp）から Wayback URL を組み立てる",
    "処理": "buildWaybackUrl を呼び、成功なら result.url を返す",
    "引数": "inputs: { original_url: string, timestamp: string }",
    "戻り値": "{ result: { url } }。失敗時は { ok: false, reason }"
  }
  */
  build_url: (inputs) => {
    const built = buildWaybackUrl(inputs.original_url, inputs.timestamp);
    return built.ok === false ? built : { result: { url: built.url } };
  },

  /*
  {
    "責務": "select_snapshot の入力（snapshots, target_timestamp）から最も近い snapshot を選ぶ",
    "処理": "selectClosestSnapshot を呼び、成功なら result.snapshot を返す",
    "引数": "inputs: { snapshots: [{ timestamp, status, url }], target_timestamp: string }",
    "戻り値": "{ result: { snapshot } }。失敗時は { ok: false, reason }"
  }
  */
  select_snapshot: (inputs) => {
    const selected = selectClosestSnapshot(inputs.snapshots, inputs.target_timestamp);
    return selected.ok === false ? selected : { result: { snapshot: selected.snapshot } };
  }
});
