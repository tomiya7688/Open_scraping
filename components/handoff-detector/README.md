# 利用者へのhandoff検知部品（開発版 v0.1）

取得済みページの要約から、自動操作を止めて利用者へ操作を引き継ぐ必要があるかを判定する部品です（Issue #63 の検知部分）。

## 重要な制限

この部品は**検知と文言の選択だけ**を行います。CAPTCHA・WebAuthn・追加ログイン・MFA の**認証の回避や突破は含みません**。検知後は自動操作を止め、利用者に依頼してください。

## 仕様

### detectHandoff(page)

- 入力：`{ url, status, title, text, hasPasswordField, hasCaptchaWidget, webauthnRequested }` の要約。
- 出力：`{ handoff: boolean, reasons: [...] }`。`reasons` は次のいずれかで、この順に並びます。
  - `captcha`：`hasCaptchaWidget` が真。
  - `webauthn`：`webauthnRequested` が真。
  - `login_required`：`hasPasswordField` が真、または `status` が 401 / 403。
  - `mfa_prompt`：`text` に「確認コード」「verification code」「2段階」を含む（英語は大文字小文字を区別しません）。
- 不正な入力（`null` や非オブジェクト）は例外にせず、検知なしとして扱います。

### handoffMessageKey(reasons)

検知理由から利用者へ依頼する文言の種類を返します。優先順は captcha, webauthn, login, mfa です。

| 理由 | キー |
| --- | --- |
| captcha | `solve_captcha` |
| webauthn | `approve_webauthn` |
| login_required | `sign_in` |
| mfa_prompt | `enter_code` |

該当が無い場合と配列でない入力は `null` を返します。

## 制約

- Node 標準のみを使います。通信・ファイル書込・外部ライブラリはありません。
- 純粋関数です。副作用はありません。
- `manifest.json` の `runtime` は持ちません。Host 統合は後続作業です。

## テスト

`node --test components/handoff-detector/test/*.test.mjs`
