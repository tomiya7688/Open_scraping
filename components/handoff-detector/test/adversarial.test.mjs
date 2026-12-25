import assert from "node:assert/strict";
import test from "node:test";

import { detectHandoff, handoffMessageKey } from "../handoff-detector.mjs";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: null・未定義・数値・文字列・配列の入力で例外を投げず、handoff を false にすること
test("非オブジェクトや配列の入力は検知なしになる", () => {
  for (const page of [null, undefined, 42, "text", [], [{ hasCaptchaWidget: true }]]) {
    assert.deepEqual(detectHandoff(page), { handoff: false, reasons: [] });
  }
});

// 目的: 循環参照を持つページ要約でも例外を投げず、検知なしとして扱うこと
test("循環参照のページ要約でも例外を投げない", () => {
  assert.deepEqual(detectHandoff(makeCircular()), { handoff: false, reasons: [] });
});

// 目的: 401 や 403 を文字列で渡した場合は、数値と違って login_required にならないこと
test("status が文字列の 401 は login_required にならない", () => {
  assert.deepEqual(detectHandoff({ status: "401" }), { handoff: false, reasons: [] });
  assert.deepEqual(detectHandoff({ status: 403 }), { handoff: true, reasons: ["login_required"] });
});

// 目的: 真偽値の代わりに文字列 "true" を渡した場合は、CAPTCHA や WebAuthn として検知しないこと
test("フラグが文字列の true では検知されない", () => {
  assert.deepEqual(
    detectHandoff({ hasCaptchaWidget: "true", webauthnRequested: "true", hasPasswordField: "true" }),
    { handoff: false, reasons: [] },
  );
});

// 目的: 全条件が揃ったとき、理由が優先順（captcha, webauthn, login_required, mfa_prompt）で並ぶこと
test("全条件が揃うと優先順で4つの理由が並ぶ", () => {
  const r = detectHandoff({
    hasPasswordField: true,
    hasCaptchaWidget: true,
    webauthnRequested: true,
    text: "Verification Code を入力",
  });
  assert.deepEqual(r.reasons, ["captcha", "webauthn", "login_required", "mfa_prompt"]);
});

// 目的: 10MB の本文の末尾にある MFA 文言を例外なく検知すること
test("10MB の本文の末尾の MFA 文言を検知する", () => {
  const text = "a".repeat(10_000_000) + "2段階認証";
  assert.deepEqual(detectHandoff({ text }).reasons, ["mfa_prompt"]);
});

// 目的: 本文が文字列でない（数値・配列・null）場合に MFA として誤検知しないこと
test("本文が文字列でなければ MFA として扱わない", () => {
  for (const text of [123, ["確認コード"], null]) {
    assert.deepEqual(detectHandoff({ text }), { handoff: false, reasons: [] });
  }
});

// 目的: handoffMessageKey が配列でない入力に null を返し、例外を投げないこと
test("handoffMessageKey の非配列入力は null になる", () => {
  for (const reasons of [null, undefined, "captcha", { 0: "captcha" }]) {
    assert.equal(handoffMessageKey(reasons), null);
  }
});

// 目的: 理由の並び順に関係なく、優先順で最初の文言キーを返すこと。10万件の配列でも例外を投げないこと
test("handoffMessageKey は並び順に依らず優先順で決まる", () => {
  assert.equal(handoffMessageKey(["mfa_prompt", "captcha"]), "solve_captcha");
  const big = Array.from({ length: 100_000 }, () => "unknown");
  big.push("login_required");
  assert.equal(handoffMessageKey(big), "sign_in");
});
