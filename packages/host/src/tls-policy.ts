/*
{
  "責務": "通信のTLS設定（入力）を表す",
  "フィールド": "rejectUnauthorized, minVersion('TLSv1.2'等), ca(PEM文字列または配列), checkServerIdentity(検証関数の差し替え有無), env(環境変数相当の連想配列)"
}
*/
export interface TlsOptionsInput {
  rejectUnauthorized?: boolean;
  minVersion?: string;
  ca?: string | string[];
  checkServerIdentity?: unknown;
  env?: Record<string, string | undefined>;
}

/*
{
  "責務": "正規化済みのTLS設定",
  "フィールド": "rejectUnauthorized(常にtrue), minVersion(TLSv1.2以上), ca(PEM配列、独自CAなしは空配列)"
}
*/
export interface NormalizedTlsOptions {
  rejectUnauthorized: true;
  minVersion: "TLSv1.2" | "TLSv1.3";
  ca: string[];
}

/*
{
  "責務": "TLS設定の拒否理由コード",
  "補足": "verification_disabled=検証無効化, tls_version_too_low=1.2未満, tls_version_unknown=解釈不能なバージョン, invalid_ca_pem=PEM形式不正, custom_verifier_forbidden=検証関数の差し替え"
}
*/
export type TlsRejectReason =
  | "verification_disabled"
  | "tls_version_too_low"
  | "tls_version_unknown"
  | "invalid_ca_pem"
  | "custom_verifier_forbidden";

/*
{
  "責務": "evaluateTlsOptions の結果。成功時は正規化値と警告、失敗時は理由コード",
  "フィールド": "ok, options, warnings または reason, detail"
}
*/
export type TlsEvaluation =
  | { ok: true; options: NormalizedTlsOptions; warnings: string[] }
  | { ok: false; reason: TlsRejectReason; detail: string };

const PEM_BLOCK = /^-----BEGIN CERTIFICATE-----\r?\n([A-Za-z0-9+/=\r\n]+?)\r?\n-----END CERTIFICATE-----\s*$/;

/*
{
  "責務": "TLSバージョン文字列を数値化する",
  "引数": "v: 'TLSv1.2' 等",
  "戻り値": "1.0/1.1/1.2/1.3、解釈不能なら null"
}
*/
function parseTlsVersion(v: string): number | null {
  const m = /^TLSv1\.([0-3])$/.exec(v);
  return m ? 1 + Number(m[1]) / 10 : null;
}

/*
{
  "責務": "TLS設定を検査し正規化する（接続は行わない純粋関数）",
  "処理": "検証無効化・NODE_TLS_REJECT_UNAUTHORIZED=0・検証関数差し替え・1.2未満を拒否。独自CAはPEM形式のみ検査し警告付きで通す",
  "引数": "input: TLS設定",
  "戻り値": "TlsEvaluation"
}
*/
export function evaluateTlsOptions(input: TlsOptionsInput = {}): TlsEvaluation {
  if (input.rejectUnauthorized === false) {
    return { ok: false, reason: "verification_disabled", detail: "rejectUnauthorized=false は許可しません" };
  }
  const envValue = input.env?.NODE_TLS_REJECT_UNAUTHORIZED;
  if (envValue !== undefined && envValue.trim() === "0") {
    return { ok: false, reason: "verification_disabled", detail: "NODE_TLS_REJECT_UNAUTHORIZED=0 は許可しません" };
  }
  if (input.checkServerIdentity !== undefined) {
    return { ok: false, reason: "custom_verifier_forbidden", detail: "checkServerIdentity の差し替えは許可しません" };
  }
  let minVersion: "TLSv1.2" | "TLSv1.3" = "TLSv1.2";
  if (input.minVersion !== undefined) {
    const n = parseTlsVersion(input.minVersion);
    if (n === null) return { ok: false, reason: "tls_version_unknown", detail: `不明なTLSバージョン: ${input.minVersion}` };
    if (n < 1.2) return { ok: false, reason: "tls_version_too_low", detail: "TLS 1.2 未満は許可しません" };
    minVersion = n >= 1.3 ? "TLSv1.3" : "TLSv1.2";
  }
  const ca = input.ca === undefined ? [] : Array.isArray(input.ca) ? input.ca : [input.ca];
  for (const pem of ca) {
    if (typeof pem !== "string" || !PEM_BLOCK.test(pem.trim())) {
      return { ok: false, reason: "invalid_ca_pem", detail: "独自CAがPEM(CERTIFICATE)形式ではありません" };
    }
  }
  const warnings = ca.length > 0 ? [`独自CAを${ca.length}件使用します。信頼範囲が広がるため接続先を限定してください`] : [];
  return { ok: true, options: { rejectUnauthorized: true, minVersion, ca: ca.map((p) => p.trim()) }, warnings };
}
