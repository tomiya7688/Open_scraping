# Cookie jar の要約（開発版 v0.1）

ユーザー提供の認証済み Cookie（Netscape 形式の cookie jar）を、値を外に出さずに要約だけ返す内製部品です（Issue #62 相当）。

## 要約

- 入力は `jar`（Netscape 形式の文字列）と `now`（任意、現在時刻の UNIX 秒）です。出力は `cookies` と `warnings` です。
- `cookies` の各要素は `name`・`domain`・`path`・`expires`・`secure`・`httpOnly` の 6 項目だけです。`value` は読まず、出力にも警告の文言にも含めません。
- 期限切れ、secure の不整合、不正な行を `warnings` に返します。不正な行は要約から外します。
- ネットワークとファイル書込みはありません（Node 標準ライブラリのみ）。

## 仕様

- `summarizeJar(inputs)`（`cookie-jar-redactor.mjs`）は純粋関数です。
- 入力：`jar`（必須、文字列）、`now`（任意、0 以上の安全な整数。省略時だけ現在時刻を読む）。
- `jar` の上限は UTF-8 で 256KiB（262144 バイト）です。超えた入力は `jar_too_large` で失敗します。
- 改行は LF と CRLF を扱います。空行と `#` で始まる注釈行は読み飛ばします。
- `#HttpOnly_` で始まる行は `httpOnly` を `true` にし、接頭辞を外して読みます。
- 行は TAB 区切りで、7 項目以上あることを求めます。domain と name は空でなく、path は `/` で始まり、フラグは `TRUE` / `FALSE`、期限は 0 以上の整数である必要があります。
- 期限 `0` はセッション Cookie とみなし、`expires` は `null` にします。
- 警告の `code`:
  - `invalid_line`: 行が不正（その行は `cookies` に入らない）。
  - `expired`: 期限が `now` 以下。
  - `secure_mismatch`: `__Secure-` か `__Host-` の接頭辞があるのに secure が `FALSE`。
  - `host_prefix_mismatch`: `__Host-` なのに path が `/` でない、または includeSubdomains が `TRUE`。
- 警告は `line`（1 始まりの行番号）と `code` だけを持ちます。

## 出力

```json
{
  "cookies": [
    { "name": "sid", "domain": ".example.com", "path": "/", "expires": 1900000000, "secure": true, "httpOnly": true }
  ],
  "warnings": [{ "line": 2, "code": "expired" }]
}
```

## 失敗コード（reason）

`invalid_input`、`missing_jar`、`jar_too_large`、`invalid_now`。

## Operation

- `summarize_jar`：入力 `jar`・`now`、出力 `cookies`・`warnings`。

## 既知の制限

- 同じ Cookie の domain と secure の組み合わせ（スキームとの関係）は検査しません。jar にはスキームが無いためです。
- Host への登録（`components/_shared/test/host-invoke.test.mjs` の SAMPLES 以外）は本部品の作業範囲外です。

## テスト

`node --test components/cookie-jar-redactor/test/*.test.mjs`
