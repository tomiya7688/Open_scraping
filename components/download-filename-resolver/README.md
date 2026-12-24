# download-filename-resolver

## 要約

取得した応答（Content-Disposition・URL・Content-Type・fallback）から、安全な保存ファイル名を決める純粋関数です。外部ライブラリを使わず、Node 標準のみで動きます。例外は投げず、不正な入力は次の候補へ進めます。

## 使い方

```js
import { resolveDownloadFilename } from "./download-filename-resolver.mjs";

resolveDownloadFilename({
  contentDisposition: "attachment; filename*=UTF-8''%E6%97%A5.txt",
  url: "https://example.com/a/b.csv",
  contentType: "text/plain",
  fallback: "saved",
}); // => "日.txt"
```

## 入力と優先順

| 順 | 候補 | 備考 |
| --- | --- | --- |
| 1 | `Content-Disposition` の `filename*` | RFC 5987。charset は UTF-8 のみ |
| 2 | `Content-Disposition` の `filename` | 引用符付きの値を読む |
| 3 | `url` のパス末尾 | パーセント復号する。URL が不正なら飛ばす |
| 4 | `fallback` | 文字列の時だけ使う |
| 5 | `download` | 上の候補がすべて空になった時の既定値 |

安全化の結果が空になった候補は飛ばし、次の候補を使います。

## 安全化

- パス区切り（`/` と `\`）を `_` に置換します。
- 制御文字（C0・DEL・C1）を除去します。
- Windows で使えない `< > : " | ? *` を `_` に置換します。
- 先頭のドットと空白、末尾のドットと空白を除去します。
- 拡張子を除いた部分が `CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9` のとき、先頭に `_` を付けます（大文字小文字は区別しません）。
- 200 文字（コードポイント）を超えたら、拡張子を残して基底名を切ります。

## 拡張子の補完

拡張子が無い時だけ、`contentType` の型部分から補います。

| contentType | 拡張子 |
| --- | --- |
| text/plain | .txt |
| application/json | .json |
| image/png | .png |
| image/jpeg | .jpg |
| application/pdf | .pdf |

他の型では補いません。

## テスト

```sh
node --test components/download-filename-resolver/test/*.test.mjs
```
