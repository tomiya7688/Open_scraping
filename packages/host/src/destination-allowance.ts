/*
{
  "責務": "接続先別の期限付き許可1件",
  "フィールド": "hostname: 正確なホスト名(小文字), expiresAtMs: 期限(epoch ms), ports: 許可ポート一覧, schemes: 許可スキーム一覧"
}
*/
export interface DestinationAllowance {
  hostname: string;
  expiresAtMs: number;
  ports: number[];
  schemes: string[];
}

/*
{
  "責務": "registerAllowance の結果",
  "フィールド": "成功時 allowances(新しい一覧), 失敗時 reason"
}
*/
export type RegisterAllowanceResult =
  | { ok: true; allowances: DestinationAllowance[] }
  | { ok: false; reason: string };

/*
{
  "責務": "許可を一覧へ追加する純粋関数（実時間に依存しない）",
  "処理": "先頭で引数の型(entry/hostname/ports/schemes/current とその要素)を検査し、不正なら invalid_input で拒否する。その後ワイルドカード、期限の過去/24時間超、範囲の空、上限(既定1000件)を検査する。同一ホストは置換する。元の配列は変更しない",
  "引数": "current: 現在の一覧, entry: 追加する許可, nowMs: 現在時刻, maxEntries: 上限(既定1000)",
  "戻り値": "{ ok:true, allowances } または { ok:false, reason }。例外は投げない"
}
*/
export function registerAllowance(
  current: DestinationAllowance[],
  entry: DestinationAllowance,
  nowMs: number,
  maxEntries = 1000,
): RegisterAllowanceResult {
  if (typeof entry !== "object" || entry === null || !Array.isArray(current)) return { ok: false, reason: "invalid_input" };
  if (
    typeof entry.hostname !== "string" ||
    !Array.isArray(entry.ports) ||
    !Array.isArray(entry.schemes) ||
    typeof entry.expiresAtMs !== "number" ||
    typeof nowMs !== "number" ||
    current.some((a) => typeof a !== "object" || a === null || typeof a.hostname !== "string")
  ) {
    return { ok: false, reason: "invalid_input" };
  }
  const hostname = entry.hostname.toLowerCase();
  if (hostname === "" || hostname.includes("*")) return { ok: false, reason: "wildcard_not_allowed" };
  if (entry.expiresAtMs <= nowMs) return { ok: false, reason: "already_expired" };
  if (entry.expiresAtMs > nowMs + 24 * 60 * 60 * 1000) return { ok: false, reason: "expiry_too_long" };
  if (entry.ports.length === 0 || entry.schemes.length === 0) return { ok: false, reason: "empty_scope" };
  const others = current.filter((a) => a.hostname !== hostname);
  if (others.length >= maxEntries) return { ok: false, reason: "allowance_limit" };
  return { ok: true, allowances: [...others, { ...entry, hostname }] };
}

/*
{
  "責務": "接続先が期限内の許可範囲に一致するか判定する純粋関数",
  "処理": "型が不正(一覧・要素・hostname・scheme が不正)なら null を返す。ホスト名完全一致、期限内(nowMs < expiresAtMs)、ポートとスキームの一致をすべて満たす許可だけを返す",
  "引数": "allowances: 許可一覧, hostname: 接続先, port: ポート, scheme: スキーム, nowMs: 現在時刻",
  "戻り値": "一致した DestinationAllowance、無ければ null"
}
*/
export function findAllowance(
  allowances: DestinationAllowance[],
  hostname: string,
  port: number,
  scheme: string,
  nowMs: number,
): DestinationAllowance | null {
  if (!Array.isArray(allowances) || typeof hostname !== "string" || typeof scheme !== "string") return null;
  const host = hostname.toLowerCase();
  const sch = scheme.toLowerCase();
  return (
    allowances.find((a) => a !== null && typeof a === "object" && Array.isArray(a.ports) && Array.isArray(a.schemes) && a.hostname === host && nowMs < a.expiresAtMs && a.ports.includes(port) && a.schemes.includes(sch)) ?? null
  );
}
