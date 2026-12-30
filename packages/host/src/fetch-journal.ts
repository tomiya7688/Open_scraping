import type { ExecutionJournal } from "@open-scraping/core";
import type { FetchAttemptRecord } from "./fetch-once.js";

/*
{
  "責務": "fetchWithRetry の試行通知を、実行ジャーナルのノード記録へ写す",
  "処理": "ノードの開始は最初の試行の started だけを記録する。再試行の途中の started と、再試行へ進む途中の failed は記録しない（ジャーナルはノード単位で、同じノードの開始は1回しか受け付けないため）。succeeded は completed（出力は status と attempts だけ）、最後の failed は failed として記録する。append が拒否（{ok:false}）を返しても例外は投げず、そのまま無視する",
  "引数": "journal: 記録先の ExecutionJournal / nodeId: ジャーナル上のノードID",
  "戻り値": "fetchWithRetry の onAttempt にそのまま渡せる関数（戻り値なし）",
  "副作用": "journal.append を呼び、ジャーナルへ記録する",
  "エラー": "例外は投げない。ジャーナルが拒否した記録は残さない（取得自体は止めない）"
}
*/
export function journalingObserver(
  journal: ExecutionJournal,
  nodeId: string
): (record: FetchAttemptRecord) => void {
  return (record: FetchAttemptRecord): void => {
    if (record.outcome === "started") {
      // 再試行の2回目以降の開始は、ノードとしてはすでに開始済みなので記録しない
      if (record.attempt === 1) journal.append("started", nodeId);
      return;
    }
    if (record.outcome === "succeeded") {
      // 出力は小さく保つため status と attempts だけにする（body・headers は入れない）
      journal.append("completed", nodeId, { status: record.status, attempts: record.attempt });
      return;
    }
    // 再試行へ進む途中の失敗は記録せず、最後の失敗だけを failed として残す
    if (record.retrying === true) return;
    journal.append("failed", nodeId);
  };
}
