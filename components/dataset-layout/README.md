# データセット配置計画（開発版 v0.1）

データセットの名前と版から、保存ファイルの配置計画を作る純粋部品です。Issue #26 の「本体・出典・版・スナップショット」のうち、配置とファイル内容の組み立てを担当します。ファイル書込みは行いません。

## 仕様

- 関数：`planDatasetLayout({ name, version, records, sourceUrls, snapshotAt })`（`dataset-layout.mjs`）。
- `name`：英数字・ハイフン・アンダースコアのみ。違反（パス区切り、`..`、空文字など）は `{ ok: false, reason: "invalid_name" }`。
- `version`：正の整数のみ。違反は `{ ok: false, reason: "invalid_version" }`。
- `records`：配列。`sourceUrls`：文字列の配列（省略時は空配列）。`snapshotAt`：文字列または `null`。型が違えば `invalid_records` / `invalid_source_urls` / `invalid_snapshot_at`。
- 成功時は `{ ok: true, name, version, files: [{ file, kind, content }] }` を返します。

## 配置

| file | kind | 内容 |
| --- | --- | --- |
| `data.jsonl` | `body` | レコードを1行1JSONにした文字列 |
| `sources.json` | `sources` | `{ "sources": [...] }` |
| `version.json` | `version` | `{ "name", "version" }` |
| `snapshot.json` | `snapshot` | `{ "snapshot_at" }` |

## 注意

- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。
- 保存先ディレクトリの決定と実際の書込みは本部品の対象外です。

## テスト

`node --test components/dataset-layout/test/*.test.mjs`
