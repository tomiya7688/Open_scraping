// Internet Archive（Wayback Machine）の URL 組立てと、取得済み snapshot 一覧からの選択を行う純粋関数群。
// ネットワーク接続もファイル書込みも行わない。

// 時刻の桁数の許容範囲（YYYY から YYYYMMDDhhmmss まで）
const TIMESTAMP_PATTERN = /^\d{4,14}$/;
// 比較用に揃える桁数（YYYYMMDDhhmmss）
const FULL_TIMESTAMP_LENGTH = 14;
// 許可する URL のプロトコル
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
// Wayback の base URL
const WAYBACK_BASE = "https://web.archive.org/web/";

/*
{
  "責務": { "isValidTimestamp": "Wayback の timestamp 形式（数字 4〜14 桁）かどうかを判定する" },
  "処理": [ "文字列であることを確かめる", "数字 4〜14 桁の正規表現と照合する" ],
  "引数": { "value": "判定する値（任意の型）" },
  "戻り値": { "valid": "形式に合えば true、それ以外は false" }
}
*/
function isValidTimestamp(value) {
  return typeof value === "string" && TIMESTAMP_PATTERN.test(value);
}

/*
{
  "責務": { "padTimestamp": "timestamp を 14 桁の数値に変換する（不完全な桁は 0 埋め）" },
  "処理": [ "文字列を右側から 0 で 14 桁まで埋める", "数値に変換する" ],
  "引数": { "timestamp": "数字 4〜14 桁の文字列（isValidTimestamp 済み）" },
  "戻り値": { "value": "14 桁に揃えた数値（例: 2020 は 20200000000000）" },
  "補足": [ "14 桁は 10^14 未満なので Number で正確に表せる" ]
}
*/
function padTimestamp(timestamp) {
  return Number(timestamp.padEnd(FULL_TIMESTAMP_LENGTH, "0"));
}

/*
{
  "責務": { "buildWaybackUrl": "原 URL と timestamp から Wayback 形式の URL を組み立てる" },
  "処理": [
    "originalUrl を URL として解析し、http または https だけを許可する",
    "timestamp が数字 4〜14 桁かを確かめる",
    "https://web.archive.org/web/<timestamp>/<url> を組み立てる"
  ],
  "引数": {
    "originalUrl": "アーカイブしたい元の URL 文字列（http または https）",
    "timestamp": "Wayback の時刻指定（数字 4〜14 桁の文字列）"
  },
  "戻り値": {
    "ok:true": "{ ok: true, url: 組み立てた URL }",
    "ok:false": "{ ok: false, reason: 理由コード }"
  },
  "エラー": {
    "invalid_url": "文字列でない、または URL として解析できない",
    "unsupported_scheme": "http と https 以外のプロトコル",
    "invalid_timestamp": "timestamp が数字 4〜14 桁でない"
  },
  "補足": [ "URL は URL クラスで正規化した href を使う", "ネットワーク接続はしない" ]
}
*/
export function buildWaybackUrl(originalUrl, timestamp) {
  if (typeof originalUrl !== "string") return { ok: false, reason: "invalid_url" };

  let parsed;
  try {
    parsed = new URL(originalUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return { ok: false, reason: "unsupported_scheme" };
  if (!isValidTimestamp(timestamp)) return { ok: false, reason: "invalid_timestamp" };

  return { ok: true, url: WAYBACK_BASE + timestamp + "/" + parsed.href };
}

/*
{
  "責務": { "selectClosestSnapshot": "取得済みの snapshot 一覧から目標時刻に最も近いものを選ぶ" },
  "処理": [
    "targetTimestamp が数字 4〜14 桁かを確かめる",
    "snapshots が配列かを確かめる",
    "形式が不正な項目と status が 200 以外の項目を除外する",
    "timestamp を 14 桁に揃えて目標時刻との差を計算する",
    "差が最も小さい項目を選ぶ。同距離なら古い（timestamp の小さい）方を選ぶ"
  ],
  "引数": {
    "snapshots": "[{ timestamp, status, url }] の配列。timestamp は数字 4〜14 桁の文字列",
    "targetTimestamp": "目標時刻（数字 4〜14 桁の文字列）"
  },
  "戻り値": {
    "ok:true": "{ ok: true, snapshot: 選ばれた { timestamp, status, url } }",
    "ok:false": "{ ok: false, reason: 理由コード }"
  },
  "エラー": {
    "invalid_timestamp": "targetTimestamp が数字 4〜14 桁でない",
    "snapshots_not_array": "snapshots が配列でない",
    "no_candidate": "除外後に候補が 1 件も残らない（空配列を含む）"
  },
  "補足": [
    "status は数値の 200 または文字列の \"200\" を許可する",
    "不完全な桁は右側を 0 埋めして比較する（例: 2020 は 20200000000000 として扱う）",
    "入力配列と各項目は変更しない"
  ]
}
*/
export function selectClosestSnapshot(snapshots, targetTimestamp) {
  if (!isValidTimestamp(targetTimestamp)) return { ok: false, reason: "invalid_timestamp" };
  if (!Array.isArray(snapshots)) return { ok: false, reason: "snapshots_not_array" };

  const target = padTimestamp(targetTimestamp);
  let best;
  let bestDistance = Infinity;
  let bestTime = Infinity;

  for (const item of snapshots) {
    // 形式が崩れた項目、200 以外の項目は候補にしない
    if (item === null || typeof item !== "object") continue;
    if (!isValidTimestamp(item.timestamp)) continue;
    if (item.status !== 200 && item.status !== "200") continue;
    if (typeof item.url !== "string") continue;

    const time = padTimestamp(item.timestamp);
    const distance = Math.abs(time - target);
    // 距離が小さい方を優先し、同距離なら古い方を選ぶ
    if (distance < bestDistance || (distance === bestDistance && time < bestTime)) {
      best = item;
      bestDistance = distance;
      bestTime = time;
    }
  }

  if (best === undefined) return { ok: false, reason: "no_candidate" };
  return { ok: true, snapshot: { timestamp: best.timestamp, status: best.status, url: best.url } };
}
