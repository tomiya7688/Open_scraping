import type { TLSSocket } from "node:tls";
import { resolveEligibleAddresses, type LookupFn } from "./network-egress.js";
import type { NormalizedTarget } from "./network-policy.js";
import { connectVerifiedTls } from "./tls-connect.js";

/*
{
  "責務": "connectVerifiedTarget の結果",
  "フィールド": "成功時は ok:true, socket(検証済みTLS接続), address(採用した判定済みIP)。失敗時は ok:false, reason, detail, failures(各候補の失敗理由)"
}
*/
export type ConnectVerifiedTargetResult =
  | { ok: true; socket: TLSSocket; address: string }
  | {
      ok: false;
      reason: string;
      detail: string;
      failures: Array<{ address: string; reason: string; detail: string }>;
    };

/*
{
  "責務": "許可判定・判定済みIPへのTLS接続・証明書のホスト名照合を1つにまとめて接続する（設計書2.1 手順4〜6）",
  "処理": "1) resolveEligibleAddresses で許可された候補を得る。拒否なら reason を返す。2) 候補を順に connectVerifiedTls で試し、最初の成功を返す。TCPを先に開く connectTarget は使わないため二重接続にならない。3) 全候補が失敗したら all_candidates_failed と各候補の失敗理由を返す。不許可アドレスで埋め合わせない",
  "引数": "target: 正規化済み接続先(NormalizedTarget), grant: { allowedCidrs? }, options: { lookup?: 名前解決の注入, timeoutMs?: 接続タイムアウトms, ca?: 追加CA証明書 }。lookup は resolveEligibleAddresses に、timeoutMs と ca は connectVerifiedTls に渡す",
  "戻り値": "Promise<ConnectVerifiedTargetResult>。成功なら { ok:true, socket, address }、失敗なら { ok:false, reason, detail, failures }",
  "副作用": "許可された候補のIPへTCP/TLS接続する。成功した socket は呼び出し側が閉じる。失敗した候補の socket は connectVerifiedTls 側で破棄済み",
  "エラー": "例外は投げない。DNS失敗・許可なし・全候補失敗はいずれも ok:false で返す"
}
*/
export async function connectVerifiedTarget(
  target: NormalizedTarget,
  grant: { allowedCidrs?: string[] } = {},
  options: { lookup?: LookupFn; timeoutMs?: number; ca?: string | Buffer | Array<string | Buffer> } = {}
): Promise<ConnectVerifiedTargetResult> {
  // 解決と許可判定。拒否ならここで終わる
  const resolved = await resolveEligibleAddresses(
    target,
    grant,
    options.lookup ? { lookup: options.lookup } : {}
  );
  if (!resolved.ok) return { ok: false, reason: resolved.reason, detail: resolved.detail, failures: [] };

  // IPv6リテラルの角括弧は TLS の照合用ホスト名から外す
  const host = target.hostname.replace(/^\[|\]$/g, "");
  // 未指定の項目は渡さず、connectVerifiedTls の既定値を使う
  const tlsOptions: { timeoutMs?: number; ca?: string | Buffer | Array<string | Buffer> } = {};
  if (options.timeoutMs !== undefined) tlsOptions.timeoutMs = options.timeoutMs;
  if (options.ca !== undefined) tlsOptions.ca = options.ca;
  const failures: Array<{ address: string; reason: string; detail: string }> = [];
  for (const address of resolved.addresses) {
    // 判定済みIPへ接続し、証明書がホスト名に一致するか確認する
    const result = await connectVerifiedTls({ host, port: target.port, resolvedAddress: address }, tlsOptions);
    if (result.ok) return { ok: true, socket: result.socket, address };
    failures.push({ address, reason: "tls_failed", detail: result.reason });
  }
  return {
    ok: false,
    reason: "all_candidates_failed",
    detail: failures.map((f) => `${f.address}: ${f.detail}`).join("; "),
    failures,
  };
}
