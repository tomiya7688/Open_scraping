import assert from "node:assert/strict";
import test from "node:test";

import { detectHandoff, handoffMessageKey } from "../handoff-detector.mjs";

// 検知なしの基準となるページ要約
const base = {
  url: "https://example.com/",
  status: 200,
  title: "Example",
  text: "ようこそ",
  hasPasswordField: false,
  hasCaptchaWidget: false,
  webauthnRequested: false,
};

test("通常ページは handoff しない", () => {
  assert.deepEqual(detectHandoff(base), { handoff: false, reasons: [] });
});

test("CAPTCHA 枠があると captcha を返す", () => {
  assert.deepEqual(detectHandoff({ ...base, hasCaptchaWidget: true }), {
    handoff: true,
    reasons: ["captcha"],
  });
});

test("WebAuthn 要求があると webauthn を返す", () => {
  assert.deepEqual(detectHandoff({ ...base, webauthnRequested: true }), {
    handoff: true,
    reasons: ["webauthn"],
  });
});

test("パスワード欄があると login_required を返す", () => {
  assert.deepEqual(detectHandoff({ ...base, hasPasswordField: true }), {
    handoff: true,
    reasons: ["login_required"],
  });
});

test("status 401 と 403 は login_required を返す", () => {
  assert.deepEqual(detectHandoff({ ...base, status: 401 }).reasons, ["login_required"]);
  assert.deepEqual(detectHandoff({ ...base, status: 403 }).reasons, ["login_required"]);
});

test("status 404 や 500 だけでは検知しない", () => {
  assert.equal(detectHandoff({ ...base, status: 404 }).handoff, false);
  assert.equal(detectHandoff({ ...base, status: 500 }).handoff, false);
});

test("「確認コード」「verification code」「2段階」で mfa_prompt を返す", () => {
  for (const text of ["確認コードを入力", "Enter the Verification Code", "2段階認証"]) {
    assert.deepEqual(detectHandoff({ ...base, text }).reasons, ["mfa_prompt"], text);
  }
});

test("MFA 文言が無い本文は mfa_prompt にならない", () => {
  assert.equal(detectHandoff({ ...base, text: "コードを確認してください" }).handoff, false);
});

test("複数の理由は優先順で並ぶ", () => {
  const r = detectHandoff({
    ...base,
    text: "verification code",
    hasPasswordField: true,
    hasCaptchaWidget: true,
    webauthnRequested: true,
  });
  assert.deepEqual(r.reasons, ["captcha", "webauthn", "login_required", "mfa_prompt"]);
  assert.equal(r.handoff, true);
});

test("不正な入力は例外にせず検知なしを返す", () => {
  for (const page of [null, undefined, "text", 42]) {
    assert.deepEqual(detectHandoff(page), { handoff: false, reasons: [] });
  }
});

test("handoffMessageKey は優先順 captcha, webauthn, login, mfa で文言キーを返す", () => {
  assert.equal(handoffMessageKey(["captcha"]), "solve_captcha");
  assert.equal(handoffMessageKey(["webauthn"]), "approve_webauthn");
  assert.equal(handoffMessageKey(["login_required"]), "sign_in");
  assert.equal(handoffMessageKey(["mfa_prompt"]), "enter_code");
  assert.equal(handoffMessageKey(["mfa_prompt", "login_required"]), "sign_in");
  assert.equal(handoffMessageKey(["mfa_prompt", "webauthn", "captcha"]), "solve_captcha");
});

test("handoffMessageKey は該当が無い場合や不正入力で null を返す", () => {
  assert.equal(handoffMessageKey([]), null);
  assert.equal(handoffMessageKey(["unknown"]), null);
  assert.equal(handoffMessageKey(undefined), null);
  assert.equal(handoffMessageKey("captcha"), null);
});
