# data URL デコーダー

data URL（`data:[<mediatype>][;base64],<data>`）を検査し、`Buffer` へ復号する部品です。外部ライブラリは使わず、`node:buffer` のみに依存します。例外は投げず、結果は戻り値で返します。

## 使い方

```js
import { decodeDataUrl } from "./data-url-decoder.mjs";

const r = decodeDataUrl("data:text/plain;base64,aGVsbG8=", { maxBytes: 1024 });
if (r.ok) {
  // r.mime === "text/plain", r.bytes は Buffer
} else {
  // r.reason で原因を判定する
}
```

## 戻り値

| 結果 | 内容 |
| --- | --- |
| `{ ok: true, mime, bytes }` | 復号に成功。`bytes` は `Buffer` |
| `{ ok: false, reason: "not_data_url" }` | scheme が `data:` でない（大文字小文字は区別しない） |
| `{ ok: false, reason: "invalid_base64" }` | base64 の文字・パディング・正規形が不正 |
| `{ ok: false, reason: "too_large" }` | 復号後のバイト数が `maxBytes` を超える |
| `{ ok: false, reason: "invalid_input" }` | 入力が文字列でない、カンマが無い、`%` の後が16進2桁でない |
| `{ ok: false, reason: "invalid_max_bytes" }` | `maxBytes` が1以上の整数でない（必須） |

## 仕様の要点

- `mediatype` を省略した場合は `text/plain;charset=US-ASCII` とします。
- `mediatype` の型部分は小文字に正規化し、パラメータはそのまま残します。
- `percent-encoding` は復号します。base64 の場合も、復号してから base64 として検査します。
- base64 は厳格に検査します（4文字単位・末尾の `=` のみ・末尾ビットが0の正規形）。
- サイズ上限は2段階で判定します。復号前は論理長（`%XX` は1、他は1文字）から判定し、復号後は実バイト数で判定します。

## 関連

- 取得の上限と SecretBroker の考え方は [セキュリティ強制の設計](../../docs/developer/reliability/security-enforcement.md) の「4. SecretBroker、DataRefとExport」を参照してください。
- テストは `node --test components/data-url-decoder/test/data-url-decoder.test.mjs` で実行します。
