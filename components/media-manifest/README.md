# 非DRMメディアマニフェスト解析部品（開発版 v0.1）

取得済みのHLS（M3U8）とDASH（MPD）のテキストを解析する部品です。Issue #65 の「マニフェスト解析」部分にあたります。

## 方針：DRM回避はしません

暗号化・DRM（`#EXT-X-KEY` の METHOD が NONE 以外、`ContentProtection` 要素）を検出した場合は、解析結果として `{ ok: false, reason: "encrypted" }` を返して対象外にします。鍵の取得、復号、DRMの回避は行いません。

## 仕様

- 通信・ファイル読込・ファイル書込は行いません。取得済みの文字列だけを扱います。
- 外部ライブラリは使わず、Node標準のみを使います。
- 不正な入力は例外にせず `{ ok: false, reason: "invalid_manifest" }` を返します。

### `parseHls(text)`

- `#EXTM3U` で始まらない場合は `invalid_manifest` です。
- マスタープレイリスト（`#EXT-X-STREAM-INF`）は `{ ok: true, type: "master", variants: [{ bandwidth, resolution, uri }] }` を返します。
- メディアプレイリスト（`#EXTINF`）は `{ ok: true, type: "media", segments: [{ duration, uri }], total_duration }` を返します。
- URIの相対解決は行いません。URIは書かれた文字列のまま返します。

### `parseDashRepresentations(xmlText)`

- `<MPD` が無い場合は `invalid_manifest` です。
- `<ContentProtection` がある場合は `encrypted` です。
- `<Representation>` を正規表現で抽出し、`{ ok: true, representations: [{ id, bandwidth, width, height, mimeType }] }` を返します。
- `mimeType` が Representation に無い場合は、外側の AdaptationSet の値を使います。
- XMLの完全な解析は行いません。Representation が1件も無い場合は `invalid_manifest` です。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/media-manifest/test/*.test.mjs`
