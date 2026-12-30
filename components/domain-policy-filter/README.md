# 初期リンクのドメイン許可・除外フィルター（開発版 v0.1）

URL候補の配列を、許可ドメイン（allow）と除外ドメイン（deny）で判定する純粋関数の部品です（Issue #24）。

## 仕様

- 入力：URL候補の配列（文字列、または `{ url }` を持つオブジェクト）と `policy: { allow?: string[], deny?: string[] }`。
- ドメインの一致はサブドメインを親ドメインに含めます（`example.com` は `www.example.com` に一致し、`badexample.com` には一致しません）。
- 大文字小文字は区別せず、末尾のドットと先頭の `*.` は無視します。IDN は URL と同じ punycode に揃えます。
- `deny` を優先します。`deny` に一致した候補は除外されます。
- `allow` が空または未指定の場合は、`deny` に一致しない候補をすべて通します。`allow` が空でなければ、いずれかに一致する候補だけを通します。
- URLとして解析できない、または `http` / `https` 以外のスキームや hostname が空の候補は `invalid_url` で除外します。
- 入力の順序は保たれます。判定は元の項目をそのまま返します。
- 外部通信・ファイル書込はありません。Node標準のみ使用します。

## 出力

```json
{ "kept": ["https://a.example.com/x"], "rejected": [{ "item": "https://evil.test/", "reason": "not_allowed" }] }
```

`reason` は `invalid_url`（解析不可）、`denied`（deny に一致）、`not_allowed`（allow に不一致）のいずれかです。
`kept` と `rejected` の合計は入力件数と一致します。

## 注意

- `policy` の `allow` / `deny` が配列でない、または文字列以外を含む場合は `TypeError` を投げます。これは呼び出し側の設定誤りとして扱います。
- IPアドレスのhostは、ドメインとして前方一致の規則にそのまま従います。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/domain-policy-filter/test/*.test.mjs`
