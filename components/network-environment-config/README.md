# ネットワーク環境設定の検証・正規化（開発版 v0.1）

利用者のネットワーク環境設定（proxy、custom CA、mTLS）を検証し、秘密を含まない正規形に変換する純粋関数の部品です（Issue #64）。

## 仕様

- 入力：`config`。`proxy`、`custom_ca`、`mtls` を任意に含むオブジェクトです。
- 出力：`normalized`（`type` は `open-scraping.network-environment-config/v1`）と `warnings`。
- 失敗は `{ ok: false, reason, message }` で返します。`reason` は固定コードです。

### proxy

- `url` は `http:` または `https:` のみ許可します。ホスト名が空の URL は拒否します。
- 認証情報（`user:pass@`）を含む場合は、出力の URL から除きます。認証情報の値は保持しません。
  この場合は `secret_ref`（参照名）が必須です。無ければ `PROXY_SECRET_REF_REQUIRED` で失敗します。
- `no_proxy` は配列で、各要素は空でない文字列です。前後の空白は除きます。
- `secret_ref` は参照名（英数字と `._-`、1〜128 文字）です。

### custom_ca

- `certificates` は 1 件以上の PEM 文字列の配列です。
- 各要素は `-----BEGIN CERTIFICATE-----` で始まり、`-----END CERTIFICATE-----` で終わる必要があります。不正なら `CUSTOM_CA_NOT_PEM` です。

### mtls

- `cert_ref` と `key_ref` の両方が必要です。参照名のみ受け付けます。
- 証明書や秘密鍵の実体（PEM）を渡すと `CREDENTIAL_VALUE_NOT_ALLOWED` で失敗します。

### 共通の拒否規則

- TLS 検証を無効化する指定（`reject_unauthorized: false`、`insecure: true`、`strictSSL: false` など）は、階層の深さに関係なく `TLS_VERIFICATION_DISABLED` で失敗します。最優先で判定します。
- `password`、`token`、`private_key` などの資格情報キーは `CREDENTIAL_VALUE_NOT_ALLOWED` で失敗します。
- 未知のフィールドは `UNKNOWN_FIELD` で失敗します。
- 設定が空の場合は成功し、`NO_NETWORK_SETTINGS` の警告を返します。

## 制約

- ネットワーク接続、ファイル読込、Node 標準ライブラリ以外の依存はありません。
- 入力オブジェクトは変更しません。失敗時の説明にも秘密の値を含めません。
- 参照名を実体へ解決する処理（秘密ストアの読込）は本部品の対象外です。Host 統合は後続作業です。
- 既存の wiring テスト（`components/_shared/test/host-invoke.test.mjs` の `SAMPLES`）へのサンプル登録は、この部品の範囲外のため未実施です。

## テスト

`node --test components/network-environment-config/test/*.test.mjs`
