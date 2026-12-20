# ObaPick手法の導入ギャップ分析

## 要約

- **目的：** Issue #79（ObaPick手法の未導入部分を導入し、参照・検証の経路を整理する）のために、AI開発に関係する既存文書を読み、ObaPick系の参照・検証の経路がどこまで整っているかを棚卸しします。
- **状態：** 調査文書。実装・設計変更はまだ行っていません。ObaPickの外部資料は取得していません。
- **最終確認日：** 2026-12-20（確認対象は `main`、コミット `c05f94e`）
- **関連文書：** [共通規約（CLAUDE.md）](../../CLAUDE.md)、[AI共通規約（AGENTS.md）](../../AGENTS.md)、[設計書の入口](../README.md)、[ロードマップ・受入条件](../roadmap.md)

`main` には ObaPick への参照が一件もありません（`git grep` で0件）。ObaPick を導入する内容は、未マージのブランチ `feat/issue-76-ai-context-reduction` にだけ存在します。このため、`main` で作業する担当者は ObaPick の手法を経路として辿れません。主な欠けは次の10件です。優先順位案は第4節に書きます。

## 1. 範囲と対象外

- **対象：** `CLAUDE.md`、`AGENTS.md`、`docs/` 配下のAI開発に関係する文書、`.claude/`（cloud-rules・skills・agents・hooks）、`tools/`、`package.json` の検査スクリプト。
- **対象外：** 製品の機能設計（`docs/components.md` など）、部品の実装内容、Webデータ抽出の研究（`docs/research/` の抽出手法）。
- **外部資料：** ObaPick（旧名 ai-context-reducer）の本文・手法・ツールは取得していません。外部の内容に関する記述はすべて**未確認**です。
- **変更の有無：** この文書の作成だけを行い、他の文書・コード・設定は変えていません。

## 2. 現状の経路

現在の `main` で、AI開発の判断に使う経路は次のとおりです。

| 経路 | 場所 | 内容 |
| --- | --- | --- |
| 入口 | `CLAUDE.md`、`AGENTS.md` | 共通ルール、サブエージェントの分担、作業の進め方。`AGENTS.md` は規約本文を持ち、`CLAUDE.md` は抜粋を持つ |
| 文書の入口 | `docs/README.md` | 設計書の目次。製品の設計文書へのリンクが中心 |
| 文書の書き方 | `.claude/cloud-rules/`（`DESIGN_DOCS_RULES.md`、`COMMENT_RULES.md`、`FORMAT_RULES.md`、`HANDOFF.md`、テンプレート類） | 設計書・コメント・整形・引き継ぎの規則 |
| 手順 | `.claude/skills/`（`start-finish-checklist`、`cloud-review`、`design-doc`、`json-like-comment` など） | 開始・完了の確認、レビュー手順、設計書とコメントの書き方 |
| 担当 | `.claude/agents/`（`implementer`、`implementer-sonnet`、`implementer-opus`、`search`、`grep`、`docs`、`code-reviewer`） | 実装・調査・レビューの担当。モデルの使い分けは `CLAUDE.md` に記載 |
| 強制 | `.claude/hooks/delegate_impl.py`、`guard_cloud.py`、`prompt_cloud.py` | 実装の委譲に関する拒否など。内容は本書では確認していません |
| 検査 | `tools/check_docs.py`、`tools/check_links.py`、`scripts/check-docs.mjs`、`scripts/check-boundaries.mjs`、`scripts/check-reliability-design.mjs` | 文書のリンク切れ・見出し・要約、境界の検査。`npm test` は `check:docs` と `check:boundaries` を含む |
| 読む場所の案内 | `docs/code-review.md`、`packages/README.md`、`components/README.md` | 製品コードのレビュー順、パッケージの役割。AI開発の変更種別ごとの案内ではない |
| 引き継ぎ | `.claude/cloud-rules/HANDOFF.md` | 文脈が約150kトークンを超えた時に、5項目（目的・現状・証拠・未完了・検証境界）を自由記述で保存する |

経路の要点は次のとおりです。

- 文書の検査（リンク・要約・到達性）は `tools/check_docs.py` と `tools/check_links.py` で行えます。どちらも標準ライブラリだけで動きます。
- 担当の分け方（実装は必ずサブエージェント、同じファイルを複数の担当に同時に編集させない）は `AGENTS.md` と `CLAUDE.md` に書かれています。
- 「次」という依頼の扱いは `CLAUDE.md` の共通ルールに書かれています。

## 3. 欠けている部分の一覧

各項目の根拠は、確認したファイル名とブランチ名で示します。

| 番号 | 欠けている部分 | 根拠（確認した場所） | 影響 |
| --- | --- | --- | --- |
| G1 | `main` にObaPickへの参照がない。出典、手法の一覧、参照の入口が存在しない | `main` 全体を `git grep` で検索し0件（`CLAUDE.md`、`AGENTS.md`、`docs/README.md` を含む） | 手法の出典を後から確認できない。別の似た名称のプロジェクトと取り違える危険がある |
| G2 | ObaPickの導入内容は未マージのブランチにだけある | コミット `98d5490`（ブランチ `origin/feat/issue-76-ai-context-reduction`）が `AGENTS.md` に3行、`docs/developer/context-reduction.md` を追加。`main` の `docs/developer/` は `reliability/` だけ | `main` の規約と、ブランチの規約が食い違う。取り込みの判断が未決定 |
| G3 | 「次」の扱いと並列の規則が衝突している | `CLAUDE.md` の共通ルールは「次」を「設計・実装を確認なしで進める」と定義し、作業の進め方の節は並列8件を目安にする。ブランチ側の記述は「次」で1件だけ進めるとする（`98d5490`） | 担当者ごとに進め方が変わる。依頼文の意味が一定しない |
| G4 | 変更の種類ごとに読む場所と確認方法を示す表がない | `docs/code-review.md` は製品コードのレビュー用。`packages/README.md` はパッケージの役割。AI開発の作業（規約・文書・検査の変更）向けの表はない | 変更箇所の探索が毎回一からになる。読みすぎ・見落としの両方が起きうる |
| G5 | 変更の影響から実行するテストを選ぶ仕組みがない | `package.json` の `test` は境界検査、文書検査、プロトタイプ、全workspace、部品テスト、テキスト出典テストを順に実行する。対象を絞る表やスクリプトはない | 小さな変更でも全体の実行が必要になり、時間と使用量が増える |
| G6 | 調査をいつ止めるかの条件がない | `CLAUDE.md` の「探索」「重い調査」は、検索手段と担当の分け方だけを書いている。`AGENTS.md` の調査の項も、結論を受け取る方法だけを書いている | 調査が長引き、使用量が増える。必要な根拠が揃ったかを判断する基準がない |
| G7 | 作業依頼の標準書式がなく、作業用メモに相当する構造がない | `.claude/cloud-rules/HANDOFF.md` は自由記述の5項目で、機械可読な形式はない。依頼の目的・非目標・完了条件・担当ファイルを固定する書式は `.claude/` 配下に見当たらない。ブランチ側には `tools/agent-context/handoff.mjs` と `context:pack` があるが未マージ | 依頼文の抜けが担当者ごとに変わる。引き継ぎ内容の検査ができない |
| G8 | 規約の本文が `CLAUDE.md` と `AGENTS.md` で重複し、場所別の指示書がない | 両方に「作業の進め方」「並列8件」「サブエージェント」「Pull Request」の記述がある | 一方だけ更新されると食い違う。`docs/developer/` に詳細を一箇所だけ置く方針が `main` には未導入 |
| G9 | ソース構造の索引（どこに何があるかの機械生成の一覧）がない | `packages/README.md`、`components/README.md`、`apps/README.md` は手で書かれた案内。生成するスクリプトは `main` にない | 構造が変わると案内が古くなる。探索の入口が人の記述に依存する |
| G10 | 文脈削減の効果を測る基準とデータがない | `tools/` は `check_docs.py` と `check_links.py` だけ。ブランチ側の `context:benchmark` は未マージ。`main` に固定の検証データ（fixture）はない | 削減の効果が測れず、導入の採否を判断できない。主張を裏付けられない |

補足：

- G2とG10は、ブランチのコミットの記述を根拠としています。ブランチ側の実装の内容は本書では確認していません。
- G9について、`scripts/` と `components/` に既存の検査はありますが、AI開発向けの索引ではありません。

## 4. 導入の優先順位案

優先順位は、影響の大きさと、手戻りの少なさで決めた案です。各案の順序は、依存関係に沿っています。

| 順位 | 内容 | 対応する欠け | 依存 | 判断が必要な点 |
| --- | --- | --- | --- | --- |
| 1 | `AGENTS.md` に、本書と ObaPick 出典への参照を一行ずつ追加する（規約の本文は増やさない） | G1 | なし | 出典の表記（旧名を含めるか）。`AGENTS.md` は必要資料へのリンクだけにする規則に従う |
| 2 | 「次」と並列規則の正本を一つに決め、`CLAUDE.md` と `AGENTS.md` の重複を解消する | G3、G8 | 1 | **利用者の判断が必要**。「次」を1件ずつにするか、並列8件を維持するか |
| 3 | 未マージブランチ（`feat/issue-76-ai-context-reduction`）の取り込みを、差分を確認して決める | G2、G7 | 2 | 取り込む範囲。`main` と食い違う部分の扱い |
| 4 | 変更種別ごとの読む場所・確認方法・テストの表を `docs/research/` の後継文書として作る。表が安定したら、スクリプトで検査する | G4、G5 | 2 | 対象とする変更の種類の分け方 |
| 5 | 依頼文の標準書式（目的・非目標・完了条件・担当ファイル・検証コマンド）と、調査の停止条件を `.claude/cloud-rules/` に書く | G6、G7 | 2 | 書式の項目数。停止条件の具体的な基準 |
| 6 | ソース構造の索引を生成するスクリプトを作り、`package.json` の検査に入れる | G9 | 4 | 生成する範囲。索引の更新頻度 |
| 7 | 文脈削減の計測用の固定データと基準を作る。計測の結果が出るまで、効果は主張しない | G10 | 3、4 | 計測の対象（どの作業を使うか）。外部資料の内容の確認（未確認の項目） |

## 5. 未確認の事項

- ObaPickの本文、手法の詳細、ツール（`change-router`、`context-pack-builder`、`scoped-guides`、`source-structure-index`、`validation-plan`、`affected-tests` など）の内容は確認していません。ブランチの記述に出てくる名称は、記述どおりの名称として扱っています。
- ブランチ側の `tools/agent-context/` の動作と検証結果は確認していません。
- 第4節の順位は案です。利用者の判断が必要な項目（順位2）は、判断が出るまで実施しません。
- `docs/README.md` の目次に本書は載せていません。目次への追加は、本書の範囲外としています。
