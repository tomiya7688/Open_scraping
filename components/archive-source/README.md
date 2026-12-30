# アーカイブ取得元の選択部品（開発版 v0.1）

Internet Archive（Wayback Machine）の URL 組立てと、取得済み snapshot 一覧からの選択を行う部品です。ネットワーク接続は行わず、ファイル書込みもしません。

## 仕様

- `buildWaybackUrl(originalUrl, timestamp)`：`https://web.archive.org/web/<timestamp>/<url>` を組み立てます。
  - `timestamp` は数字 4〜14 桁のみ許可します。それ以外は `{ ok: false, reason: "invalid_timestamp" }` です。
  - 入力 URL は `http` と `https` のみ許可します。他のプロトコルは `unsupported_scheme`、解析できない入力は `invalid_url` です。
- `selectClosestSnapshot(snapshots, targetTimestamp)`：`snapshots`（`[{ timestamp, status, url }]`）から目標時刻に最も近い snapshot を返します。
  - `status` が 200 以外（数値の 200 と文字列の `"200"` のみ許可）の項目と、形式が不正な項目は除外します。
  - 同距離の場合は古い方を選びます。
  - 時刻は右側を 0 埋めして 14 桁に揃えて比較します（例：`2020` は `20200000000000`）。
  - 候補が 1 件も無い場合（空配列を含む）は `no_candidate` で失敗します。
- 失敗は例外にせず `{ ok: false, reason }` で返します。入力は変更しません。

## 部品の operation

| operation | 入力 | 出力 |
| --- | --- | --- |
| `build_url` | `original_url`, `timestamp` | `result.url` |
| `select_snapshot` | `snapshots`, `target_timestamp` | `result.snapshot` |

契約 ID は `open-scraping.archive-source/v1` です。`manifest.json` は `validateComponentManifest` で検証でき、`worker.mjs` は共通の `components/_shared/worker-shim.mjs` で stdio JSON-RPC に接続します。

## 注意

- 実際のアーカイブ取得（HTTP 通信）と、snapshot 一覧の取得（CDX API 等）は行いません。一覧は呼び出し側が用意します。
- Host 統合は後続作業です。

## テスト

`node --test components/archive-source/test/*.test.mjs`
