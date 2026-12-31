# AI Context

作業開始時に [AGENTS.md](AGENTS.md) と対象 Issue を確認してください。次の表で対象を絞り、正本・実装・対応テストを開いてください。表は入口であり、受け入れ条件や実際の差分に応じて探索範囲を広げてください。

## タスク別の参照先

| 作業               | 設計・契約                                              | 実装                                                                 | テスト                                                                       |
| ------------------ | ------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| FlowConfig・契約   | [契約](docs/contracts.md)                               | [検証器](packages/contracts/src/validator.ts)                        | [契約テスト](packages/contracts/test/contracts.test.mjs)                     |
| Core・停止・再開   | [実行設計](docs/runtime.md)                             | [実行](packages/core/src/execution.ts)                               | [実行テスト](packages/core/test/execution.test.mjs)                          |
| Host・worker・権限 | [Host設計](docs/component-host.md)                      | [Host](packages/host/src/component-host.ts)                          | [Hostテスト](packages/host/test/component-host.test.mjs)                     |
| 外部部品・取得経路 | [部品設計](docs/components.md)                          | [取得ルーター](components/acquisition-router/acquisition-router.mjs) | [部品テスト](components/acquisition-router/test/acquisition-router.test.mjs) |
| AI開発・参照経路   | [コンテキスト運用](docs/developer/context-reduction.md) | [変更経路](tools/agent-context/change-router.mjs)                    | [経路テスト](tools/agent-context/test/change-router.test.mjs)                |

## 探索と検証

- 名前やパスが分かる場合は CodeGraph または `rg` で定義・呼び出し元を絞り、原文と対応テストを確認してください。
- 必要なら `npm run context:route -- --changed <path>` で検証候補を取得してください。候補の表示はテスト実行を意味しません。
- 再現条件、対象実装、合格判定が確認できたら探索を終えてください。不明な点や共有契約への影響があれば呼び出し元と関連テストを追加確認してください。
- 対象テストを実行してください。共有契約や実行境界を変更した場合は `npm run verify` も実行してください。未実施・失敗・未確認を区別して記録してください。
- JavaScript・TypeScript・JSON・Markdown・YAML の変更ファイルを `npm run format -- <path> [<path>...]` で整形し、`npm run format:check -- <path> [<path>...]` で確認してください。対象にはリポジトリ内のファイルを明示してください。Pythonなど他の言語には各言語のフォーマッターを使用してください。
