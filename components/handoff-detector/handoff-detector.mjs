/*
{
  "責務": "取得済みページ要約から、自動操作を止めて利用者へ引き継ぐ必要（CAPTCHA・WebAuthn・追加ログイン・MFA）を判定する",
  "処理": "要約の各フィールドを見て該当する理由を優先順（captcha, webauthn, login_required, mfa_prompt）に集める。認証の回避や突破は行わない",
  "引数": "page: { url, status, title, text, hasPasswordField, hasCaptchaWidget, webauthnRequested }",
  "戻り値": "{ handoff: boolean, reasons: string[] }",
  "補足": "純粋関数。通信・ファイル書込・外部ライブラリは使わない"
}
*/

// 理由の優先順。reasons はこの順で並ぶ
const REASON_ORDER = ["captcha", "webauthn", "login_required", "mfa_prompt"];

// MFA の画面と判定する文言（小文字化した本文に含まれるかで判定する）
const MFA_PHRASES = ["確認コード", "verification code", "2段階"];

/*
{
  "責務": "ページ要約から handoff の要否と理由を判定する",
  "処理": "各条件（CAPTCHA枠、WebAuthn要求、パスワード欄または401/403、MFA文言）を確認し、該当理由を優先順に並べる",
  "引数": "page: 取得済みページ要約。null や非オブジェクトの場合は検知なしとして扱う",
  "戻り値": "{ handoff: boolean, reasons: string[] }。reasons が空なら handoff は false",
  "副作用": "なし",
  "エラー": "例外は投げない。不正な入力は検知なしとして扱う",
  "補足": "認証の回避・突破の処理は含めない"
}
*/
export function detectHandoff(page) {
  // 入力が要約オブジェクトでない場合は何も検知しない
  if (page === null || typeof page !== "object") {
    return { handoff: false, reasons: [] };
  }

  // 検知された理由を集める集合
  const found = new Set();

  // CAPTCHA の枠が存在する
  if (page.hasCaptchaWidget === true) {
    found.add("captcha");
  }

  // WebAuthn による承認が要求されている
  if (page.webauthnRequested === true) {
    found.add("webauthn");
  }

  // パスワード欄がある、または HTTP 401/403 で認証が必要と判断する
  if (page.hasPasswordField === true || page.status === 401 || page.status === 403) {
    found.add("login_required");
  }

  // 本文に MFA 関連の文言がある
  if (typeof page.text === "string") {
    const lower = page.text.toLowerCase();
    if (MFA_PHRASES.some((phrase) => lower.includes(phrase.toLowerCase()))) {
      found.add("mfa_prompt");
    }
  }

  // 優先順に並べ替えて返す
  const reasons = REASON_ORDER.filter((reason) => found.has(reason));
  return { handoff: reasons.length > 0, reasons };
}

/*
{
  "責務": "検知理由から利用者へ依頼する文言の種類を決める",
  "処理": "理由の配列を優先順（captcha, webauthn, login, mfa）で走査し、最初に該当した種類のキーを返す",
  "引数": "reasons: detectHandoff が返した理由の文字列配列",
  "戻り値": "\"solve_captcha\" | \"approve_webauthn\" | \"sign_in\" | \"enter_code\" | null。該当が無い場合は null",
  "副作用": "なし",
  "エラー": "配列でない入力は null として扱い、例外は投げない",
  "補足": "reasons の並び順に依存せず、優先順で判定する"
}
*/
export function handoffMessageKey(reasons) {
  // 配列でない入力は依頼なし扱い
  if (!Array.isArray(reasons)) {
    return null;
  }
  // 理由の種類から文言キーへの対応（優先順に並べる）
  const keyByReason = [
    ["captcha", "solve_captcha"],
    ["webauthn", "approve_webauthn"],
    ["login_required", "sign_in"],
    ["mfa_prompt", "enter_code"],
  ];
  for (const [reason, key] of keyByReason) {
    if (reasons.includes(reason)) {
      return key;
    }
  }
  return null;
}
