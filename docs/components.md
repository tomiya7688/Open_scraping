# 外部部品と標準配布

[設計書一覧](README.md)

改訂日：2026-09-22。部品名、契約名、操作名は設計案。採用・実装済みではない。

## 1. 「内製」の意味

内製は開発・保守の主体を示し、コアに実装するという意味ではない。標準同梱、公式、他者製、商用・非商用、ローカル・リモートは別の属性として管理する。

本プロジェクトが保守するブラウザや検索も、他の実装と同じ公開APIを提供する部品にする。独立したパッケージとして更新・交換でき、コアから特別な内部処理を直接呼ばない。

外部部品を必ず外部サーバーに置く必要はない。ローカルプロセス、別サービス、既存APIへのアダプター、必要なら同一プロセス内の実装も契約上は扱える。隔離・停止能力は別途表示する。

## 2. 内製ブラウザの初期範囲

**既存のオープンソースブラウザを基盤にし、必要な操作を本プロジェクトのAPIで呼べるようにする。** 描画エンジン、JavaScriptエンジン、一般ブラウザの全UIを自作する計画ではない。

提供する操作の案は起動、ページ作成・移動、状態取得、再読み込み、セッション開き直し、終了、キャンセル。プロファイル・ダウンロード委譲・要求制御等は能力として宣言する。

初期候補はChromiumまたはFirefox系と、Playwright等の制御実装を包むアダプター。ChromiumはOSSプロジェクトで、Playwrightは対応するブラウザ版を管理する。PlaywrightのFirefoxは専用の修正版で、通常配布版をそのまま操作するものではない。[S1](references.md#s1) [S12](references.md#s12)

コアがPlaywrightに依存するのではなく、ブラウザ部品がPlaywrightに依存する。上流版、ブラウザ版、アダプター版を個別に固定・記録する。

薄いアドレス欄や操作画面を付ける場合も、同じブラウザ部品APIを呼ぶ。GUIのボタンにPlaywrightの操作コードを直書きしない。GUIなしで同じ操作を使えるようにする。

検索成功を保証しない方針は維持する。起動・再読み込み等の契約試験と、特定サイトの検索結果が得られるかの試験を分ける。

## 3. 内製検索の初期範囲

**既存OSSの検索ソフトウェアを再利用し、検索要求と結果を共通APIで扱える部品を提供する。** 初期案はメタ検索・サイト検索を中心にし、Web全体の独自インデックスを必須にしない。

候補のSearXNGは検索APIを公開している。利用する出力形式はインスタンス側の設定にも依存するため、JSON等の利用可否を接続時に確認する。[S5](references.md#s5)

候補の組み合わせは「SearXNG＋共通APIアダプター」。SearXNGを必須依存にするのではなく、Google、DuckDuckGo、Bing、Yahoo、サイト内検索の部品などと同じ検索契約で選択する。上流が提供するAPIや検索結果を、本プロジェクトが独自に生成していると表示しない。

検索部品が複数エンジンを内部で使う場合、実問い合わせ先、選択設定、サブ要求の進捗・消費を公開する。上位フローと内部メタ検索の二重実行や、二重の均等配分を起こさないよう担当層を設定する。

後から独自インデックス検索を追加しても、同じ検索契約の別部品で表現する。コアに検索のランキングやインデックス処理を追加しない。

## 4. 公開する部品契約の案

| 契約 | 実処理の責務 | 操作例 |
| --- | --- | --- |
| `browser.session/v1` | ブラウザの制御・プロファイル・復旧 | open, navigate, reload, reopen, close |
| `query.interpreter/v1` | 意図分解、検索語・条件の提案 | interpret |
| `search.provider/v1` | 検索、サイト定義、ページ送り、候補列挙 | search, next, validate_source |
| `candidate.filter/v1` | 検索結果・初期リンクの条件評価 | apply |
| `download.provider/v1` | データの取得、再試行情報、取得来歴 | fetch |
| `download.filter/v1` | 取得前メタデータ／取得直後データの評価 | apply |
| `data.process/v1` | 本文・表の抽出、変換、特徴・タグ・スコア計算 | process |
| `data.select/v1` | 条件の組合せ、採用・除外・保留の結果 | select |
| `dataset.store/v1` | 本体・出典・解析等の保存、一覧、スナップショット | ingest, list, snapshot, read |
| `dataset.export/v1` | ファイル・CSV・JSONL・ZIP等への出力 | export |

型、操作、エラー、停止、進捗、データ参照の共通部分を固定する。部品固有の設定はマニフェストのスキーマで公開し、コアにベンダー別の設定分岐を書かない。

「検索フィルター」「ダウンロードフィルター」「後処理フィルター」は画面上の段階を示す。取得前はURL・ヘッダー等、取得後は実データというように入力型と評価対象を明示する。取得していない内容を評価済みとしない。

単に通過させるだけのフィルターノードを必須挿入しない。フィルターのない接続も正規のフローとする。

## 5. 依存の注入

検索部品がブラウザを必要とするときは、「標準Chromiumの内部実装」ではなく`browser.session/v1`を要求する。利用者が選んだ実装をホストが束縛する。

部品が別部品を呼ぶ場合も登録した依存先を公開API経由で呼び、実行ID、キャンセル、待機、予算を共有する。UIや部品内で無断の検索サービス・ブラウザへ切り替えない。

依存先をコアの秘密の既定値で補完しない。標準配布のプリセットが選ぶ値と、利用者が固定した値を保存して表示する。

ブラウザを使わないAPI検索やHTTPダウンロードには、その能力を満たす限りブラウザ依存を要求しない。

## 6. インストールと互換性

マニフェストにID、版、提供契約と対応操作、設定・入出力スキーマ、依存契約、必要な権限、停止能力、実行環境、上流・ライセンス情報を持たせる。

契約名が同じだけでは全てのオプションが共通とは限らない。必須操作と任意能力を分け、未対応オプションを黙って捨てない。実行ごとに解決した実装・版・設定を固定する。

標準同梱は配布マニフェストで選択する。コアのimport、固定IDへの特例、標準品だけの非公開APIを設けない。標準品を別実装へ交換しても、コアとGUIの業務処理は修正不要であることを試験する。

ライセンス・通知・改変配布・商標等の扱いは採用する部品・版ごとに確認する。商用か非商用かだけで適否や配布条件を決めない。MozillaのMPL FAQも利用と再配布の条件を区別している。[S13](references.md#s13)

## 7. 取り外しと障害

取り外す部品が未使用なら、対象フローには影響しない。使用中なら該当する操作・依存先を表示し、停止・完了・設定変更を必要に応じて行う。

必要な検索・保存部品を取り外したフローを、そのまま実行できると保証しない。不足したノードの実行不能と、コアが壊れたことは別である。

保存部品が残る構成では、解析・選別部品を取り外しても元データを閲覧・出力できる。保存部品自体の交換にはデータ移行または互換リーダーが必要な場合がある。API互換と保存形式の互換を混同しない。

## 8. 配布物の見方

標準版は「GUI＋コア＋ホスト＋初期部品セット＋プリセット」である。コア単体版やCLI構成も可能にする。

1.0.0の三種類、1.1.0の動画対応は標準構成としての製品能力であり、コアに画像用・動画用の実装が増えることを意味しない。

## 9. 内製部品の実装状態（2026-12-19時点）

次の内製部品は、component.json 相当の manifest、README、試験を備えた純粋関数として `components/` 配下に実装済みです。実行環境（worker.mjs の配線）と配布パッケージへの組み込みは未実施です。

| 部品 | Issue | 実装内容 | 未実装 |
| --- | --- | --- | --- |
| exact-duplicate-filter | #35 | SHA-256 の完全一致判定。先勝ちで残し、重複は `of` で参照 | worker.mjs の配線 |
| near-duplicate-filter | #35 | NFKC 正規化、日本語3-gram の Jaccard 類似度 | 大量データ向けの索引 |
| search-planner | #32 | 重み付きの均等配分と端数の決定的な配分 | 検索エンジンとの接続 |
| selection-combiner | #33 | 判定の all / any による結合（kept / rejected / review） | 部品間の配線 |
| quality-filter | #34 | 文字数（コードポイント）、読めない文字の割合による判定 | 言語判定 |
| numeric-normalizer | #30 | 単位を保持した数値の抽出。位取り語つきの単位は曖昧扱い | 換算 |
| jsonld-extractor | #47 | `application/ld+json` の抽出と @graph の展開 | HTML 解析器による厳密な抽出、Microdata、RDFa |
| data-url-decoder | #66 | data URL の検査と復号。サイズ上限と base64 の正規形検査 | 外部 URL の取得 |

並列の判定に使う背圧ゲート（`BackpressureGate`）は `packages/core` に実装し、公開しています。待機の発動条件は #85 の未実装項目として残しています。

## 10. 内製部品の追加実装（2026-12-19時点）

次の内製部品を、manifest・README・試験を備えた純粋関数として `components/` 配下に追加しました。いずれも通信・ファイル書込を行いません。worker.mjs による実行環境への配線は未実施です。

| 部品 | Issue | 実装内容 | 未実装 |
| --- | --- | --- | --- |
| domain-policy-filter | #24 | 許可・除外ドメインの判定（deny 優先、サブドメインは親に一致） | 初期リンクとの接続 |
| output-writer | #27 | TXT・Markdown・CSV・JSONL の文字列生成。出典（source）の欠落を拒否 | ZIP 化とファイル書込 |
| download-pacing | #25 | ホストごとの最小間隔の計算と、取得記録の追記 | 実際の中断・再開 |
| image-filter | #36 | 最小サイズ・形式・最大バイト・pHash 近似重複、誤除外率の測定 | 画像のデコード |
| ai-origin-policy | #88 | exclude / hold / keep の振り分けと来歴（provenance）の付与 | 既存判定器との配線 |
| dataset-layout | #26 | 名前・版から保存ファイルの計画（data.jsonl・sources.json・version.json・snapshot.json） | ファイルへの書込 |
| site-search-config | #18 | 追加サイト設定の検証、検索URLの生成（{q} は encodeURIComponent） | 検索の実行 |
| table-normalizer | #50 | 表の layout / data 分類、ヘッダ補完、{raw, value} の保持 | HTML 表の解析 |

## 11. 内製部品の追加実装（2026-12-19 第3回）

次の内製部品を、manifest・README・試験を備えた純粋関数として `components/` 配下に追加しました。いずれも通信・ファイル書込を行いません。worker.mjs による実行環境への配線は未実施です。

| 部品 | Issue | 実装内容 | 未実装 |
| --- | --- | --- | --- |
| extraction-metrics | #54 | フィールド単位の precision・recall・F1（マイクロ・マクロ平均） | 公開ベンチマークデータの取り込み |
| quality-report | #84 | 網羅度・有効値率・来歴の整合（source・capturedAt）の集計 | 端から端の実行と配線 |
| acquisition-router | #69 | 要求 capability を満たす経路の選択、失敗経路の除外、失敗理由の統一（code・retryable） | 実際の取得との接続 |
| media-manifest | #65 | HLS（マスター・メディア）と DASH の Representation の解析。暗号化は対象外として拒否 | 実際の取得と再生 |
| main-content-scorer | #49 | リンク密度・テキスト長・ボイラープレートタグによる段落の本文判定 | HTML 解析、neural fallback |
| wrapper-repair | #53 | 複数 fingerprint による照合と破損検出。自動修復は行わず候補提示のみ | tree edit による自動修復 |
| handoff-detector | #63 | CAPTCHA・WebAuthn・ログイン・MFA の検知と利用者への依頼種別。回避は行わない | 実際の画面操作 |
| query-interpreter | #31 | 規則ベースの条件分解（除外・件数・情報源）、同義語展開、手動・自動の選択 | LLM による解釈 |

## 12. 実行環境への配線（2026-12-19時点）

内製部品は、`components/_shared/worker-shim.mjs` を介して stdio JSON-RPC（Content-Length フレーム）の worker として起動できます。各部品は manifest.json（契約検証済み）と worker.mjs を持ち、`npm run test:components`（`npm test` に含む）で全 operation の応答を確かめます。

失敗の扱いは次のとおりです。
- 純粋関数が `ok:false` を返した時は、status `failed`（error.code = reason）にします。
- 成功時は manifest の出力キーに包んで `succeeded` にします。

この時点で解消した事項は次のとおりです。
- numeric-normalizer は ok:false を failed（ambiguous・not_string）に統一しました。欠損（missing）は succeeded のままです。
- near-duplicate-filter、search-planner、quality-filter は、戻り値の `ok` を外し outputs へ包むように揃えました。
- handoff-detector に操作 `message_key`（handoffMessageKey）を追加しました。
- wrapper-repair の find_best_match と detect_breakage は、入力 `minScore`（任意、既定 3）を受け取ります。
- フロー定義からの呼び出しを `packages/host/src/flow-runner.ts` の `runFlow` に追加しました。manifest の登録、束縛解決、invoker の作成、FlowRun の開始をまとめ、失敗は例外でなく値（stage と reason）で返します。
- `runFlow` は実行時の入力注入（options.inputs）に対応しました。未知の名前と型の不一致は stage `inputs` の失敗値になります。
- `runFlow` は束縛解決の後に markRunUsage、終了時（finally）に releaseRun を呼びます。実行中の部品は registry.remove で外れません。
- `packages/core/src/waiting-queue.ts` に待機付きの有界キュー（WaitingBoundedQueue）を追加しました。満杯時はFIFOで待ち、時間切れは `timeout` の値で返します。Issue #85 の待機部分にあたります。

残っている事項は次のとおりです。
- 待機キューは、まだ全段の処理へ組み込んでいません。メモリ上限と AbortSignal による中断も未実装です。
- FlowRun の restore は未実装です。
- 25部品すべてをホストの実行経路で呼ぶ検査を `components/_shared/test/host-invoke.test.mjs` に追加しました（25件成功）。

## 13. 第4回の内製部品（2026-12-20時点）

次の8部品を純粋関数として追加し、worker.mjs とmanifest.json を備えました。すべて Node 標準ライブラリのみを使い、ネットワーク接続やファイル書込みはしません。統合検査（`components/_shared/test/host-invoke.test.mjs`）で、実際のワーカー経路から呼べることを確認しています。

| 部品 | Issue | 操作 | 範囲 |
| --- | --- | --- | --- |
| binary-payload-decoder | #61 | decode_protobuf / decode_cbor | Protobuf の wire format と最小限の CBOR。CBOR の浮動小数（半精度・単精度・倍精度）と不定長は対応済み。Protobuf の group・CBOR のタグと単純値は未対応 |
| sse-parser | #58 | parse_sse | WHATWG の仕様に従うパース。チャンク境界・CRLF・複数行 data を扱う。retry は出力しない |
| archive-source | #67 | build_url / select_snapshot | Wayback の URL 組立てと、最も近い時刻の選択。CDX 取得と HTTP は未実装 |
| hydration-state-extractor | #56 | extract_hydration_states | __NEXT_DATA__・__INITIAL_STATE__・__NUXT__ などの埋め込み状態。JavaScript は実行しない |
| image-candidate-classifier | #29 | classify_images | 元画像・プレビュー・アイコンの区別と MIME 食い違いの警告。画像データは扱わない |
| network-environment-config | #64 | normalize_network_config | proxy・custom CA・mTLS の検証。認証情報はマスクし参照名のみ受け取る。TLS 検証の無効化は拒否する |
| warc-reader | #68 | read_warc | WARC 1.0 の読取り。gzip は先頭が 1f 8b なら展開して読む（展開後の上限 64 MiB、超過は too_large、展開失敗は invalid_gzip）。MHTML は対象外 |
| extraction-benchmark-metrics | #54 | aggregate_benchmark | ベンチマーク単位の集計（マクロ・マイクロ平均）。マイクロ平均は tokens が無い時に件数平均で代用し、method に記録する |

残っている事項は次のとおりです。
- Issue はいずれも Refs のみで、閉じていません。各 Issue の完了条件（大規模試験や実サイトでの検証など）は未達です。
- 取得の実行（HTTP・CDX・ブラウザ経由）はこの節の部品には含まれません。
- 独立レビュー（cloud-review）は未実施です。

## 14. 第5回の内製部品と実行の追加（2026-12-20時点）

次の4部品と、実行まわりの追加を行いました。部品はすべて純粋関数で、Node 標準ライブラリのみを使います。

| 部品・追加 | Issue | 内容 | 範囲 |
| --- | --- | --- | --- |
| repeat-record-detector | #48 | 簡易な DOM 木から、同じ子タグ列が兄弟として繰り返す領域を見つける | HTML 解析は含まない。深さとノード数の上限で打ち切る |
| mp4-metadata | #39 | MP4 の箱を読み、ブランド・長さ・トラックの幅と高さを返す | moov と trak のみ再帰。tkhd は整数部のみ |
| media-format-registry | #38 | 動画形式の対応表で判定し、HLS・DASH は manifest 種別にする | HEVC・AV1 は対応外。DRM を含むものは supported:false（#65 の方針） |
| ExecutionJournal（core） | #10 | 追記専用のジャーナルから完了済みノードの出力を復元し、再開対象を決める | FlowRun への組込み、永続化、世代管理は未実装 |

実行まわりの追加は次のとおりです。
- `components/ai-text-origin-filter` の巨大入力による落下を直しました。フレーム上限を shim と同じ 4MiB にし、256KiB を超える text は failed を返します。
- 全部品への敵対的入力テスト（`components/_shared/test/adversarial-inputs.test.mjs`）を追加しました。36部品・45操作を、空・型違い・1MB 文字列・深いネスト・特殊キーの入力で確かめます。
- 商品比較の標準フロー例（`docs/examples/product-compare-flow.json`）を追加しました。重複除去と品質確認の2段を含みますが、2段は直列に接続できません。重複除去の出力（ID の配列）と品質フィルターの入力（項目の配列）の型が合わないためです。変換の部品が必要です。

残っている事項は次のとおりです。
- Issue はいずれも Refs のみで、閉じていません。完了条件（大規模試験や実サイトでの検証など）は未達です。
- ExecutionJournal は FlowRun に組み込まれていません。
- 独立レビュー（cloud-review）は未実施です。

## 15. 第6回の内製部品と実行の追加（2026-12-20時点）

次の6部品と、実行の追加を行いました。部品はすべて純粋関数で、Node 標準ライブラリのみを使います。ネットワーク接続は含みません。

| 部品・追加 | Issue | 内容 | 範囲 |
| --- | --- | --- | --- |
| search-result-parser | #19〜#22 | Google・Bing・DuckDuckGo・Yahoo の検索結果 HTML から、順位・タイトル・URL・抜粋を取り出す | 正規表現による抽出。入れ子や属性内の `>` は誤ることがある。検索の実行は含まない |
| meta-search-merger | #23 | 複数エンジンの結果を Reciprocal Rank Fusion で統合し、URL で重複を除く | URL の正規化は末尾スラッシュとフラグメントの除去のみ |
| composed-tree-walker | #57 | 簡易な木を、Shadow DOM と iframe の文書も含めて走査する | ブラウザは使わない。深さ・要素数の上限で打ち切る |
| network-response-normalizer | #55 | 取得済みの応答から JSON と GraphQL を取り出す | 2xx 以外と 1MiB 超の応答は除外して理由を記録する |
| record-projector | #41 | ID の配列で項目を選び、元の順序を保つ | 商品比較フローの重複除去と品質確認をつなぐ変換 |
| ExecutionJournal の組込み（core） | #10 | FlowRun に journal を渡すと、開始・完了・失敗を追記し、再開時は完了済みの出力を復元して未完了ノードだけを実行する | 不整合なジャーナルはコンストラクタで例外になる |

残っている事項は次のとおりです。
- 商品比較フロー例（`docs/examples/product-compare-flow.json`）は、まだ record-projector を使うように更新していません。
- ExecutionJournal の永続化、世代管理、障害注入の試験は未実装です。
- Issue はいずれも Refs のみで、閉じていません。完了条件は未達です。
- 独立レビュー（cloud-review）は未実施です。

## 16. 第5回の実装（描画結果・TLS設定・ジャーナルの永続化）

第5回では、描画結果の検証、TLS 設定の検証、実行ジャーナルの永続化を追加しました。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| render-capture-decoder | #60 | PNG と JPEG の先頭から寸法と形式を読み、mime の不一致と寸法の異常を検出する | ピクセルの復号はしない。サイズ上限を超える入力は failed を返す |
| evaluateTlsOptions（host） | #82 | 証明書検証の無効化、環境変数 `NODE_TLS_REJECT_UNAUTHORIZED=0`、TLS 1.2 未満を拒否する。独自 CA は PEM として検査し、警告付きで許可する | 設定の検証のみ。実接続での SNI・ホスト名の照合と接続先別の許可は未実装 |
| ExecutionJournal の永続化（core） | #10 | JSON Lines への直列化と復元を追加する。切れた最終行は捨てて `truncated` を返し、途中の破損行は `corrupt_line` で拒否する | ファイル入出力と世代管理は未実装 |

残っている事項は次のとおりです。
- 商品比較フロー例（#41）は第17節で直列接続しました。
- TLS の接続時検証（SNI・ホスト名照合）と、ジャーナルのファイル入出力は未実装です。
- Issue はいずれも Refs のみで、閉じていません。
- 独立レビュー（cloud-review）は未実施です。

## 17. 商品比較フローの直列接続（flow-item-bridge）

商品比較フロー例（#41）の2段が型の不一致で接続できなかったため、変換部品 `flow-item-bridge` を追加し、既存部品は変更せずに直列にしました。

| 不一致 | 解消方法 |
|---|---|
| フロー入力（byte-items/v1）と record-projector の records（record-items/v1） | `bytes_to_records` が bytes を JSON として復号し、id 付きの項目にする |
| detect の出力 result（exact-duplicate-result/v1）と ids（record-ids/v1） | `extract_kept_ids` が `kept` の ID 配列を取り出す |
| selected（record-items/v1）と judge の items（quality-items/v1） | `records_to_quality_items` が id を保ち、`text`（無ければ `name`）を text にする |

接続順は detect、extract_kept_ids、bytes_to_records、project_records、records_to_quality_items、judge です。例は `docs/examples/product-compare-flow.json`、試験は `packages/host/test/product-compare-flow.test.mjs` です。純粋関数のみで、ネットワークとファイル書込みは行いません。

## 18. 第6回の実装（ジャーナルのファイル入出力）

第6回では、実行ジャーナルをファイルへ保存・復元する仕組みを host 側に追加しました（Issue #10）。core には入出力を入れません。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| appendJournalEvent / loadJournalFile（host） | #10 | JSON Lines を1行ずつ追記し、読み込んで parseJournal に渡す。ファイルが無ければ空として扱う。切れた最終行は truncated、途中の破損は拒否 | 世代管理・ロック・fsync の保証は未実装 |

残っている事項は次のとおりです。
- ジャーナルの世代管理と、書込み中の同時実行の扱いは未実装です。
- Issue #10 は Refs のみで、閉じていません。

## 19. 第7回の実装（接続時のホスト名照合の設定）

第7回では、接続時に使う TLS オプションと、証明書のホスト名照合を純粋関数として追加しました（Issue #82）。実際の接続やDNS解決はしません。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| buildTlsConnectOptions（host） | #82 | 判定済みの IP へ接続するための tls.connect オプションを作る。SNI にホスト名を入れ、rejectUnauthorized は常に true。IP のホストでは SNI を入れない | 実際の接続は含まない |
| verifyPeerIdentity（host） | #82 | 証明書の subjectaltname とホスト名を、Node の checkServerIdentity で照合する | 実ソケットでの検証は未実施 |

残っている事項は次のとおりです。
- 実際の接続で、このオプションを使い、接続後の証明書を照合する処理は未実装です。
- Issue #82 は Refs のみで、閉じていません。

## 20. 第8回の実装（実接続での証明書照合）

第8回では、判定済みの IP へ実際に TLS 接続し、接続後の証明書をホスト名と照合する `connectVerifiedTls` を追加しました（Issue #82）。DNS 解決は行いません。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| connectVerifiedTls（host） | #82 | buildTlsConnectOptions の結果で接続し、secureConnect 後に verifyPeerIdentity で照合する。不一致・接続エラー・タイムアウトは ok:false を返し、socket を破棄する | 接続先別の期限付き許可・リダイレクトごとの再検証は含まない（別途 redirect-policy で扱う） |

残っている事項は次のとおりです。
- Issue #82 の残りは、接続先別の期限付き許可と、TLS の詳細な設定（証明書の失効確認など）です。Issue は Refs のみで、閉じていません。

## 21. 第9回の実装（フロー実行と共有スケジューラーの接続）

第9回では、フロー定義のノードに任意の `resource_keys` を追加し、`runFlow` に `scheduler` を渡すと、資源キーを持つノードだけリースを取ってから実行するようにしました（Issue #9）。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| resource_keys（contracts） | #9 | ノードの任意項目。文字列の配列で、重複と空文字は不可 | 資源キーの意味（ホスト名など）は部品・運用が決める |
| runFlow の scheduler オプション（host） | #9 | scheduler と resource_keys の両方があるノードだけ、invoke の前に acquire し、finally で release する。request_id は `run_id:node_id` | scheduler が無ければ従来どおり。複数 run の共有は、同じ scheduler を渡すことで行う |

残っている事項は次のとおりです。
- 取消・拒否されたリースの扱いは、ノード単位の failed に限る。フロー全体の中断との連携は未実装です。
- Issue #9 は Refs のみで、閉じていません。

## 22. 第10回の実装（並列8件）

第10回では、8件の部品と評価文書を並列に作りました。いずれも純粋関数で、ネットワーク接続やファイル書込みはしません。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| text-extractor | #28 | HTML から本文・項目を取り出し、要素パスとオフセットを出典として保持する | 入力は 256KiB まで |
| cookie-jar-redactor | #62 | Netscape 形式の cookie jar を要約する。値は返さず、期限切れ・secure の不整合を警告する | 入力は 256KiB まで |
| cache-export-decoder | #59 | ユーザーが書き出したキャッシュの JSON を読む。ブラウザへは直接アクセスしない | 256件・1エントリ 1MiB まで。body は返さない |
| video-chunk-planner | #40 | セグメント一覧から、完了済みを除いたチャンク計画を作る | 10000セグメントまで。チャンク長は 1〜600秒 |
| profile-validator | #37 | 標準構成の部品一覧を検証する（未知の部品・操作、重複） | 200部品まで |
| dash-mpd-parser | #65 | MPD の Representation（codecs・帯域・セグメント数）を読む。DRM を含む MPD は failed にする | DRM 回避はしない |
| 視覚抽出 fallback の評価 | #52 | 評価の目的・比較軸・候補・採否の基準を文書化する | 数値は未測定 |
| 学習型 DOM 抽出 fallback の評価 | #51 | 同上 | 数値は未測定。ライセンスは未確認 |

残っている事項は次のとおりです。
- 評価文書（#51・#52）は、実測による比較をまだ行っていません。
- 各 Issue は Refs のみで、閉じていません。

## 23. 第11回の実装（並列6件）

第11回では、残りの Issue のうち、この環境で進められる6件を並列に進めました。いずれも純粋関数か、文書の追加です。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| destination-allowance（host） | #82 | 接続先・ポート・スキームごとの期限付き許可を判定する。期限切れ・範囲外は拒否、ワイルドカードは拒否、期限は 24 時間以内 | 実際の接続への組込みは未実施 |
| stage-capacity（core） | #85 | 4段（Discovery・Fetch・Store・Export）の容量・メモリ上限・待機時間の設定を検証する | 実行への組込みは未実施 |
| OS 監視の設計（docs/emergency-stop.md） | #42 | Esc・マウス操作の監視対象、権限、プラットフォームごとの方式を整理する | この環境では検証できない。方式は未検証 |
| WebRTC 受信の評価（docs/research） | #70 | 比較軸・候補・採否の基準を文書化する | 外部取得はしない |
| ObaPick 手法の棚卸し（docs/research） | #79 | 参照・検証の経路の現状と、欠けている部分（10件）を整理する | 外部資料は未確認 |
| 抽出 benchmark suite の設計（docs/research） | #54 | 目的・指標・保存形式を設計する | データは取得しない。利用条件は未確認 |

残っている事項は次のとおりです。
- 期限付き許可と段の容量設定は、まだ実行の経路に組み込んでいません。
- 各 Issue は Refs のみで、閉じていません。

## 24. 第12回の実装（期限付き許可のリダイレクト接続と入口の硬化）

第12回では、期限付き許可をリダイレクト判定に接続し、新しい2つの純粋関数の入口を硬化しました（Issue #82、#86）。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| redirect-policy の allowances オプション（host） | #82 | 期限付き許可を、リダイレクト判定の追加の許可ソースとして受け取る。未指定なら従来どおり | 実際の接続への組込みは、この判定の利用側で行う |
| destination-allowance・stage-capacity の入口検証 | #86 | 型違い・null・getter の例外を ok:false で返す。敵対的入力テストで確かめる | 他の部品の入口は、今回は対象外 |

残っている事項は次のとおりです。
- 期限付き許可と段の容量設定は、まだ実行の経路の全体には組み込んでいません。
- Issue #82・#86 は Refs のみで、閉じていません。

## 25. 第13回の実装（フロー実行への段の容量の接続）

第13回では、フロー定義のノードに任意の `stage` を足し、`runFlow` の `stage_capacity` で段ごとの同時実行数を制限しました（Issue #85）。

| 対象 | Issue | 内容 | 制限 |
|---|---|---|---|
| stage（contracts） | #85 | ノードの任意項目。空でない文字列。段の名前の集合は制限しない | 段の名前は運用が決める |
| stage_capacity（host の runFlow） | #85 | 段ごとの同時実行数（capacity）を効かせる。上限を超えたノードは待機し、待ち時間（wait_timeout_ms）を過ぎると failed（reason は stage_capacity_timeout）になる。状態は runFlow ごとに持つ | max_memory_bytes は検査しない。段の設定は validateStageCapacity で検証する |

残っている事項は次のとおりです。
- max_memory_bytes による、メモリ上限の実施は未実装です。
- Issue #85 は Refs のみで、閉じていません。

## 26. 第14回の実装（段ごとの実メモリの判定の部品）

第14回では、`max_memory_bytes` を実行時に効かせるための2つの部品を追加しました（Issue #85）。どちらも単独で、フロー実行にはまだ接続していません。

| 部品 | 場所 | 役割 |
| --- | --- | --- |
| 段の実メモリの判定 | `packages/core/src/stage-memory.ts` の `evaluateStageMemory` | 測定値と上限を比べ、上限を超えた段を返す。I/O はしない。入力が不正なら例外を投げる |
| 実メモリの取得 | `packages/host/src/rss-sampler.ts` の `sampleProcessRss` | 指定した pid の常駐メモリを返す。Linux は `/proc/<pid>/status`、Windows は PowerShell の WorkingSet64。取れない場合は null |

判断の理由: 見積もりの書き込みを利用者に求める方式は、見積もりが外れると効かないため採りませんでした。実測の方式を採ります。

未実装（次の作業）:
- 段ごとに担当の worker の pid を集め、一定間隔で `sampleProcessRss` を呼び、`evaluateStageMemory` で判定する。超過時は実行中のノードを failed にする。
- Windows の測定は実機で未確認です。CI の Windows 環境で試験を通してから、段の判定に入れます。
- Issue #85 は Refs のみで、閉じていません。

## 27. 第15回の実装（段の実メモリを定期的に測る監視）

第15回では、段ごとの担当 worker の pid を集めて RSS を一定間隔で測り、上限を超えた段を通知する `StageMemoryMonitor` を追加しました（Issue #85）。フロー実行には、まだ接続していません。

| 対象 | 内容 |
| --- | --- |
| `StageMemoryMonitor`（`packages/host/src/stage-memory-monitor.ts`） | 測定値を `evaluateStageMemory` で判定し、超過した段の組が変わった時だけ `onExceeded` を呼ぶ。測定が周期を超えて続く間は、次の周期を飛ばす |
| `openWorkerSession` の pid | 戻り値に読み取り専用の `pid` を加えた。既存の振る舞いは変えない |

判断の理由: 通知は超過の組が変わった時だけにし、同じ通知を繰り返さないようにしました。RSS が取れない pid は、その段の判定から外します。

未実施・次の作業:
- フロー実行（`runFlow`）への接続。段と pid の対応を、実行中のノードから得る必要があります。超過時は実行中のノードを failed にします。
- Linux 以外の OS では RSS が取れないため、通知の動作は Linux でのみ確かめています（Windows は CI で結果を見ます）。
- Issue #85 は Refs のみで、閉じていません。

## 28. 第16回の実装（8件並列の追加部品と不具合の修正）

第16回では、残りの Issue から8件を並列で進めました。部品は純粋関数で、ネットワーク接続やファイル書込みはしません。

| 対象 | 内容 |
| --- | --- |
| websocket-frame-decoder（#58） | RFC 6455 のフレームを解析する。予約済みのオペコードと不正な UTF-8 は拒否する |
| microdata-extractor（#47） | itemscope・itemprop を読み、入れ子の item を別に扱う。結果は1000件で打ち切る |
| mhtml-reader（#68） | multipart/related の MHTML を読む。テキストは復号し、バイナリは base64 のまま返す |
| hls-playlist-parser（#65） | マスター・メディアのプレイリストを読む。鍵つき（DRM など）は PROTECTED で拒否する |
| msgpack-decoder（#61） | MessagePack を復号する。ext 型は拒否し、深さは64まで |
| 段の実メモリの判定の試験（#85） | 疎配列・NaN・__proto__ などの入力を試す。疎配列は TypeError で止める |
| WaitingBoundedQueue の負荷試験（#85） | 10000件の並列な投入・取り出しで、容量・FIFO・件数を確かめる |
| 通信先の判定の試験（#82、#86） | IPv4 互換・SIIT・6to4 の埋め込み IPv4 を、埋め込まれた IPv4 で判定する |

不具合の修正:
- IPv6 に埋め込まれた IPv4 を公開アドレスと誤判定していた件を直しました（`::127.0.0.1`、`::ffff:0:127.0.0.1`、`2002:7f00:1::`）。SSRF の防御に関わります（Issue #82）。
- 疎配列の samples・limits を黙って判定していた件を直しました。TypeError で止めます（Issue #85）。

`npm run test:components` は、各部品の `test/*.test.mjs` も実行するようにしました。以前は部品の個別テストが自動の検査に入っていませんでした。

未実施・制限:
- 対応する Issue（#47、#58、#61、#65、#68、#82、#85、#86）は Refs のみで、閉じていません。
- 部品は部品一覧（components/README.md）への登録をしていません。
- 独立レビュー（cloud-review）は未実施です。

## 29. 第17回の実装（許可判定つきの検証済み TLS 接続）

第17回では、接続先の解決・許可判定と、証明書のホスト名照合つきの TLS 接続を組み合わせた `connectVerifiedTarget` を追加しました（Issue #82）。これで、判定・解決・接続の経路を1つの関数で通せます。

| 対象 | 内容 |
| --- | --- |
| connectVerifiedTarget | resolveEligibleAddresses で許可された候補を得て、候補ごとに connectVerifiedTls で接続する。最初に成功した socket を返す |

設計上の判断:
- connectTarget は TCP を先に開くため、TLS 用には使わない（二重接続になる）。
- 失敗した候補の理由は connectVerifiedTls が文字列で返すため、reason は一律 `tls_failed` とし、元の理由を detail に入れる。

未実施・制限:
- 実フロー（runFlow）の経路への接続は未実装です。部品はまだ、この関数を呼ばない。
- 接続先ごとの期限付き許可（#82 の別の項目）との統合は未実装です。
- Issue #82 は Refs のみで、閉じていません。

## 30. 第18回の実装（429・Retry-After の再試行方針）

第18回では、取得の再試行を決める純粋関数 `decideRetry` と `parseRetryAfter` を core に追加しました（Issue #85）。時刻と乱数は引数で受け取り、I/O は行いません。

| 対象 | 内容 |
| --- | --- |
| parseRetryAfter | Retry-After を秒数または HTTP 日付（IMF-fixdate）として読む。不正値は null。1日で切る |
| decideRetry | 429・500・502・503・504 と通信切断を再試行対象とする。試行回数の上限と指数バックオフ（1時間で切る）。Retry-After があれば優先する |

設計上の判断:
- HTTP 日付は IMF-fixdate 形式だけを受け付けます。
- 恒久エラー（404 など）は、試行回数が上限でも not_retryable を返します。
- status が省略された場合は再試行しません。

未実施・制限:
- 再試行の実行（実際の取得への接続）は未実装です。
- 予算と backoff の再開時の持ち越し、checkpoint 復旧の再現は未実装です。
- Issue #85 は Refs のみで、閉じていません。

## 31. 第19回の実装（再開時の再試行予算の持ち越し）

第19回では、再開時に再試行の記録から予算の状態を再構成する純粋関数 `carryOverRetryBudget` と、再試行してよいかを判定する `mayRetryAfterResume` を core に追加しました（Issue #85）。I/O は行いません。

| 対象 | 内容 |
| --- | --- |
| carryOverRetryBudget | key ごとに試行数・最後の試行時刻・未確定の有無・成功の有無を集計する |
| mayRetryAfterResume | 成功済みなら再試行しない。試行数が上限に達したら再試行しない。未確定だけでは止めない |

設計上の判断:
- 開始したが結果が無い試行（requested）は、成功として扱わず、試行数には数えます。これにより、再開時に同じ試行を無かったことにして二重計上することを防ぎます。
- 成功の記録は、後から別の結果が来ても消しません。

未実施・制限:
- 実行ジャーナルへの再試行の記録の追加は未実装です（ジャーナルの形は変えていません）。
- 再試行の実行（取得の経路への接続）は未実装です。
- Issue #85 は Refs のみで、閉じていません。

## 32. 第20回の実装（ジャーナルから再試行の記録への読み替え）

第20回では、実行ジャーナルの既存の記録（開始・完了・失敗）を、再試行の記録（`RetryAttemptRecord`）へ読み替える `retryRecordsFromJournal` を追加しました（Issue #85）。ジャーナルの形は変えていません。

| 対象 | 内容 |
| --- | --- |
| retryRecordsFromJournal | 開始を試行とし、直後の完了は成功、失敗は失敗、結果が無いものは未確定（requested）とする。試行番号は開始の数 |

設計上の判断:
- 既存の記録だけで試行の意味が決まるため、ジャーナルの契約（種類）を変えません。影響は core の1モジュールに閉じます。
- 読み替えた記録は `carryOverRetryBudget` に渡せます。未確定の試行は inDoubt として残ります。

未実施・制限:
- 再試行の実行（取得の経路への接続）は未実装です。
- seq が数値でない場合の検査は行っていません（ジャーナルの解析側で検査済みの前提です）。
- Issue #85 は Refs のみで、閉じていません。

## 33. 取得経路の設計（設計のみ。実装は未着手）

この節は、取得（Fetch 段）の経路をどの部品でつなぐかを決める設計です。実装はまだありません。

### 33.1 前提

- host には、HTTP の送受信層がまだありません。接続（TLS）・許可判定・再試行の方針・予算・ジャーナルは揃っていますが、リクエストとレスポンスを扱う層が欠けています。
- 既存の部品の役割は次のとおりです。

| 部品 | 役割 |
| --- | --- |
| connectVerifiedTarget（host） | 許可された候補へ、証明書を照合しながら TLS 接続する |
| redirect-policy・destination-allowance（host） | リダイレクト先と期限付きの許可を判定する |
| decideRetry・parseRetryAfter（core） | ステータスと Retry-After から再試行の要否と待ち時間を決める |
| carryOverRetryBudget・mayRetryAfterResume（core） | 再開時に試行数と未確定の試行を持ち越す |
| retryRecordsFromJournal（core） | 実行ジャーナルの記録を再試行の記録へ読み替える |
| StageMemoryMonitor・stage_capacity（host・core） | 段の同時数と実メモリを制限する |

### 33.2 取得1回の流れ

1. 接続先を正規化し、許可（期限付きの許可を含む）を判定する。拒否なら、その試行は行わない。
2. connectVerifiedTarget で接続する。失敗はネットワーク障害として扱う。
3. HTTP リクエストを送り、ステータスと Retry-After を得る。（この送受信層は未実装）
4. リダイレクトなら、1 に戻って新しい接続先を判定する。
5. decideRetry で、再試行するか、待つ時間はどれだけかを決める。再試行する場合は、待ってから 1 に戻る。
6. 試行の開始と結果を、実行ジャーナルに記録する（開始・完了・失敗）。

### 33.3 再開時の扱い

- 再開時は、ジャーナルを retryRecordsFromJournal で読み替え、carryOverRetryBudget で予算を再構成する。
- mayRetryAfterResume が false なら、そのノードは再試行しない。
- 未確定（開始したが結果が無い）の試行は、成功として扱わず、試行数には数える。

### 33.4 未決の点

- HTTP の送受信層を、どの部品として作るか（host の新しい操作か、既存の worker 経路に載せるか）。
- 送受信層を host の中に作るか、worker に閉じ込めるか。接続の権限（TLS の検証）は host 側で保つ必要があります。
- 取得の結果（本文）を、どの形で後続の段（Store など）へ渡すか。
- 予算（件数・時間・バイト）の単位と、ユーザーが設定する値の形。

### 33.5 次の実装の候補

1. HTTP の送受信層（host）。接続は connectVerifiedTarget を使い、送受信だけを作る。
2. 取得1回の流れ（33.2）を、1つの host 関数にまとめる。
3. ジャーナルへの試行の記録（開始・完了・失敗）を、取得の経路から書く。

## 34. 第22回の実装（HTTP/1.1 GET の送受信層）

第22回では、取得経路の送受信層の最初の部分として、接続済みの socket の上で HTTP/1.1 の GET を送り、応答を読む `exchangeHttpGet` を追加しました（Issue #85・取得経路）。

| 対象 | 内容 |
| --- | --- |
| exchangeHttpGet | 要求を送り、ステータス・ヘッダ・本文を読む。Content-Length・chunked・接続の閉じるまでの3方式に対応。上限（ヘッダ・本文）とタイムアウトを持つ |

設計上の判断（33.4 の未決の点への回答）:
- 送受信層は host に置きます。TLS の検証と接続の権限を host に残すためです。socket は connectVerifiedTarget が作ったものを受け取ります。
- ヘッダ注入を防ぐため、path・ヘッダ値に CR または LF を含むものは拒否します。Host と Connection は呼び出し側からは上書きできません。
- リダイレクトと再試行は追いません。呼び出し側が判定します。
- 例外は、引数の型と範囲（TypeError・RangeError）だけです。それ以外は ok:false の理由で返します。

未実施・制限:
- 本文なしの応答（204・304・HEAD）は特別扱いしていません。
- 複数の Content-Length が矛盾する場合は malformed_response にしています。
- 取得の1回の流れ（33.2）への接続は未実装です。
- Issue #85 は Refs のみで、閉じていません。

## 35. 第23回の実装（取得の1回の流れと再試行）

第23回では、設計 33.2 の取得の流れを1つにまとめた `fetchWithRetry` を追加しました（Issue #85・取得経路）。接続（connectVerifiedTarget）・送受信（exchangeHttpGet）・再試行の判定（decideRetry）を順につなぎます。

| 対象 | 内容 |
| --- | --- |
| fetchWithRetry | 1試行ごとに接続し、GET を送り、結果を判定する。429・5xx・通信の失敗は再試行し、4xx（429を除く）は恒久失敗として終える。3xx は追わず、redirect と location を返す |

設計上の判断:
- 時刻（now）・待機（sleep）・接続（connect）は注入できます。試験は実時間を使いません。
- 試行ごとの開始と結果を onAttempt で通知します。ジャーナルへの記録は呼び出し側が行います。
- 失敗の理由は、再試行の途中では原因（connect_failed・exchange_failed・status_番号）を、最後の試行では返り値と同じ値を使います。

未実施・制限:
- リダイレクトは追いません。呼び出し側が、新しい接続先を判定して取得し直します。
- invalid_request（要求の不備）も通信の失敗と同じく再試行します。恒久的な要求不備を区別するかは未決です。
- 取得の結果を、後続の段（Store など）へ渡す経路は未実装です。
- Issue #85 は Refs のみで、閉じていません。

## 36. 並列作業の件数の強制（開発の仕組み）

並列作業の目安（8件）を、文章の約束だけでなく仕組みで守らせます。これは製品の機能ではなく、開発の進め方の仕組みです。

| 対象 | 内容 |
| --- | --- |
| tools/batch.py | 並列の束（バッチ）の件数を宣言する（start）、残りを確認する（status）、閉じる（end）。8件未満は理由が必須 |
| .claude/hooks/delegate_impl.py | Agent の起動ごとに、宣言した件数を超える起動と、宣言の無い起動を拒否する |

設計上の判断:
- 件数は宣言の時点で決め、起動ごとに数えます。拒否された起動は数えません。
- 8件未満の宣言には理由が必要です。依存関係のある作業は、理由を書けば少ない件数で宣言できます。
- 状態は .claude/state/batch.json に置きます（Git 管理外）。

未実施・制限:
- フックは件数の超過だけを止めます。8件以内に収まるかは見ていません。
- 比率の台帳（agent-usage.json）とは別々に数えます。

## 37. 取得の恒久失敗と試行のジャーナル記録（Issue #85）

取得の再試行に、2つの決定を加えました。

| 決定 | 内容 | 理由 |
| --- | --- | --- |
| invalid_request を恒久失敗にする | 要求の不備（CR/LF の混入など）は再試行せず、attempts 1 で invalid_request として終える | 同じ要求は何度送っても成功しないため |
| 途中の失敗はジャーナルに書かない | 再試行の途中の failed は記録せず、最初の started と最後の completed または failed だけを記録する | ExecutionJournal は failed の後の started を拒否するため、途中の失敗を書くと成功した取得が failed のまま残る |

ジャーナルに入れる出力は status と attempts だけです。本文とヘッダは入れません。ジャーナルへの記録が拒否されても、取得の結果はそのまま返します（取得を止めない）。

未実施: 途中の試行の詳細（再試行の回数ごとの理由）は、ジャーナルでは追えません。必要になれば、ジャーナルの形を変える判断をします。

## 38. 並列作業の第1バッチ（8件）

並列の8件で、次の部品と部分を追加しました。部品の試験はそれぞれの README と test に置きます。

| 対象 | 内容 | 試験 |
| --- | --- | --- |
| download-filename-resolver（#66） | Content-Disposition と URL から安全な保存名を決める | 11 |
| wrapper-fingerprint-matcher（#53） | 複数の指紋で抽出の目印の破損を判定し、最も近い候補を選ぶ | 10 |
| webtable-classifier（#50） | 表がデータ表かレイアウト用かを判定する | 13 |
| site-search-url-builder（#18） | サイト内検索の URL を、エンコードと予約名の検査つきで組み立てる | 14 |
| provenance-consistency-checker（#84） | 出力レコードの来歴が取得記録と整合するかを検査する | 10 |
| shared-budget（#85、core） | 並列処理で1つの上限を分け合う予約・解放 | 11 |
| acquisition-route（#69、core） | 要求を満たす取得経路の選択と、失敗記録による無効化 | 11 |
| 並列作業の件数の仕組み | 宣言の件数は下限。超える起動は拒否しない | 手動検証 |

未実施: 上の部品は、まだ manifest・worker・フロー定義に配線していません（実行環境への接続は次の作業）。core の2件は index.ts に未登録です。

## 39. フロー実行での接続先の検証（Issue #82）

フロー実行の取得段で、宣言のあるノードだけ接続先を検証してから部品を実行するようにしました。宣言の無いノードの挙動は変えていません。

| 決定 | 内容 | 理由 |
| --- | --- | --- |
| 接続先の宣言は runFlow の実行時入力 `destinations`（ノードID→host と port）に置く | フロー定義の node には入れない | node の形は contracts で additionalProperties:false のため、node に新しい項目を足すと解決段階で拒否される。contracts の変更は、この作業の対象外のため行わない |
| 許可は `destinationGrantFor(target)` で得る | 戻り値が undefined の接続先は、接続もDNS解決もせず失敗にする | 許可の出所（設定・期限付き許可）は呼び出し側に任せ、既定は拒否にするため |
| 接続検証は部品の実行の直前に行い、成功した socket は閉じる | DestinationInvoker は connectVerifiedTarget の結果だけを使う | 送受信層（HTTP）はまだ無く、今回の目的は接続先の検証を実行の経路に通すことだけのため |
| 失敗はノードの失敗（例外）にし、runFlow は ok:false（stage execute）で返す | 理由は destination_not_granted または destination_<検証の理由> | 既存の SchedulingInvoker と StageMemoryInvoker と同じ失敗の扱いにそろえるため |
| 宣言の検査は実行の前（plan 段階） | 未知のノードID、空・不正な host、範囲外の port は plan の失敗値 | 副作用（部品の登録の印付け）より前に拒否するため |

使い方: `runFlow(flow, { destinations: { 取得ノードID: { host, port } }, destinationGrantFor, destination_options })` です。`destination_options` には名前解決の注入（試験用）・タイムアウト・追加CAを渡せます。

未実施・制限:
- 接続先の宣言をフロー定義に書けるようにするには、contracts の node 形式を変える必要があります。この設計書の範囲外のため、次の作業にします。
- 検証した接続は閉じるだけで、HTTP の送受信には使いません（送受信層との接続は別作業）。
- 同じ検証を複数回行うため、リダイレクトごとの再検証は含みません（redirect-policy の作業で扱う）。
- Issue #82 は Refs のみで、閉じていません。

## 40. 段ごとの処理への共有予算の適用（Issue #85）

runFlow に共有予算（`shared_budget`）を渡せるようにしました。予算は、フロー内の並列なノードが1つの総量を分け合うために使います。

| 決定 | 内容 | 理由 |
| --- | --- | --- |
| 予約はノードの実行の直前に行う | スケジューラのリースを取った後、部品を呼ぶ直前に `reserve(costOf(node))` を呼ぶ | リースや段の待機の間は枠を塞がず、実際に走っているノードだけが枠を使う |
| 実行後は成功・失敗とも解放する | 部品の呼び出しが終わったら、成功でも失敗（例外を含む）でも `release` する | 失敗したノードの枠を残すと、後続のノードが不要に止まるため |
| 枠が足りなければ failed にする | 失敗理由は `budget_exhausted`、段は `execute` とする。ノードは実行しない | 既存の段の失敗（stage_capacity_timeout など）と同じ扱いにし、フローの `on_node_failure` の方針に従わせるため |
| costOf の既定値は 1 | `costOf` を省略すると全ノードの消費量は 1 になる | 予算の値を「同時に進められるノードの数の上限」として読めるようにするため。重さを変えたい呼び出し側だけが `costOf` を指定する |
| 消費量の不正は plan で失敗させる | 1以上の整数でない値や、`costOf` の例外は、実行前に `stage: "plan"` の ok:false にする。予約はしない | `reserve` の `invalid_amount` を `budget_exhausted` に混ぜると、呼び出し側の誤りが枠不足に見えてしまうため |
| 共有予算が無い時は変えない | `shared_budget` を省略すると既存の経路のまま動く | 既存の試験と既存の呼び出し側の挙動を保つため |

未実施・制限は次のとおりです。

- core の index は shared-budget を再公開していません。そのため host は `SharedBudgetPort`（reserve と release の構造的な型）を持ち、試験だけが core の dist を相対パスで読みます。index への再公開は別の変更で扱います。
- フロー定義（JSON）や CLI からは予算を指定できません。runFlow の引数だけです。
- 予算を複数の実行で共有するかは、呼び出し側が同じ createSharedBudget の結果を渡すかで決まります。runFlow は予算を作りません。

## 41. 第4バッチの実装（配線と敵対的試験）

第4バッチでは、新規部品の実行環境への配線と、敵対的入力の試験を追加しました。

- cdx-response-parser: manifest・worker・sample を追加し、host から呼べるようにしました。壊れた応答（malformed_row）は失敗（ok:false）、行の無い応答（empty）は空の成功（result: []）です。
- 敵対的試験を追加しました: cdx-response-parser（7件）、warc-reader（gzip 系）と binary-payload-decoder（CBOR 系）（15件）、共有予算（9件）、再試行方針（5件）、HTTP 送受信（7件）。
- リリース署名のワークフロー（.github/workflows/release-attest.yml）を追加しました（Issue 78）。タグの push と手動実行だけで動きます。この環境では GitHub Actions を実行できないため、実行は未検証です。
- 負数や NaN の試行回数は、再試行方針では例外（TypeError・RangeError）で止まる仕様のままです。

決めた理由: 壊れた CDX 応答を成功として通すと、入力の不備が結果に現れないため、失敗にしました。

## 42. 第5バッチの実装（品質指標の部品と、敵対的試験で見つかった不具合の修正）

この節は、品質レポートの指標の部品（Issue #84）と、未整備だった敵対的試験（Issue #86）を追加した作業を記録します。

### 42.1 決めたこと

- 品質指標の部品 `field-accuracy-metrics` を追加しました。分母が0の指標は、`value` を `null` にし、理由を入れます。0 と書くと、計算できない値が良い値に見えるため、`null` にしました（`docs/quality-report-design.md` の表も合わせました）。
- 引数が `null` のときは、未指定（`undefined`）と同じ既定値として扱います。例外を投げず、結果の形（`ok`・`reason`）は変えません。
- 循環参照・BigInt・巨大な値では、例外を投げず `ok:false` か既定の結果を返します。
- 深い木は、再帰をやめて、訪問済みの集合を持つ反復で処理します（`wrapper-repair`）。
- `__proto__` のようなキーは、自身のキーとして保持します（`Object.create(null)` や `Object.defineProperty` を使います）。

### 42.2 試験と修正

- 敵対的試験を、未整備だった52部品に追加しました。敵対的試験のある部品は、合計61部品になりました（`node tools/security_gate.mjs` で確認）。
- 試験で見つかった不具合は、20部品・28件でした。すべて、ソースを直して通しています。試験の期待値は緩めていません。
- `extraction-metrics` の `scoreFields`（配列以外の入力）は、既存の試験が `TypeError` を期待するため、例外のまま残しました。

### 42.3 未解決点

- `wrapper-repair` の訪問済みの集合は、同じノードを複数の親が共有する木では、2回目以降を飛ばします。JSON 由来の木では通常起きません。
- `findBestMatch`（`wrapper-fingerprint-matcher`）の不正入力は、既存の仕様どおり `TypeError` のままです。「例外を投げない」方針の対象に含めるかは、次の作業で決めます。
- 品質指標の部品は、設計書の一部（精度・網羅度・過剰率・来歴整合率）のみを計算します。`status` と `provenance` の組み立ては、まだ行いません。

### 42.4 検証

- `npm test` は終了コード0、失敗0件でした。
- `python3 tools/check_docs.py` は問題ありませんでした。
- `node tools/security_gate.mjs` は終了コード0でした（敵対的試験のある部品は61件）。
## 43. 取得経路と取得処理の接続（Issue #82・#69）

host に `fetchAcquisition`（packages/host/src/acquisition-fetch.ts）を追加しました。経路の選択・接続・GET・再試行・次の経路への切り替えを1つの流れにまとめます。

| 決定 | 理由 |
| --- | --- |
| 既存の selectRoute・connectVerifiedTarget・exchangeHttpGet・decideRetry を直接つなぐ | fetchWithRetry は再試行を内部で行うため、試行ごとの予算の予約を挟めないため |
| 403 と 451 は blocked、他の HTTP エラーは http_error、応答の時間切れは timeout、残りは other とする | [取得経路の設計](acquisition-route-design.md) 3.2 の対応表に従うため |
| blocked 以外の失敗でも次の経路へ進み、同じ経路は1回の取得で1度だけ選ぶ | 設計 4.3 に従い、切り替えの回数を経路の数までに抑えるため |
| 予算は試行ごとに1を予約し、試行が終わったら解放する。再試行の待機中は持たない | 待っている取得が、他の取得の枠を塞がないようにするため |
| 予算切れ（budget_exhausted）と許可の拒否（destination_denied）は、経路の失敗に記録せず取得を止める | 経路を替えても直らないため |
| ジャーナルは開始と終了の2件だけにする。完了の記録には status・attempts・routeId・routeFailures を入れる | 第37節の決定に合わせ、本文とヘッダを残さないため |
| 例外は投げず、不正な入力は invalid_input、想定外の例外は internal_error で返す | 呼び出し側が戻り値だけで判定できるようにするため |

制限は次のとおりです。

- 全経路が同じ接続先へ HTTP の GET を送ります。経路ごとの接続先と、browser などの別の取得方法は未対応です。
- 失敗したときの routeFailures は戻り値だけに入ります。ExecutionJournal の failed は出力を持てないため、記録には残りません。
- 接続の時間切れは other になります。connectVerifiedTarget の結果に、時間切れを表す値が無いためです。
- リダイレクト（3xx）は追わず、成功として返します。
- runFlow からはまだ呼んでいません。

## 44. 第6バッチの実装（抽出・判定の部品を7件追加）

第6バッチでは、未実装だった Issue の部品を、部品ごとのフォルダに閉じて追加しました。すべて標準ライブラリだけで書き、外部への通信は行いません。共有ファイルは lead が統合しました。

| 部品 | Issue | 内容 |
|------|-------|------|
| rdfa-extractor | #47 | RDFa（property・typeof・content 等）を、出典の要素パス付きのレコードにする。vocab は展開しない |
| unit-normalizer | #30 | 「12 万円」「1,234.5 kg」等を、元の値・数値・単位に分ける。曖昧なものは推測せず ambiguous にする |
| image-similarity-matcher | #36 | 知覚ハッシュのハミング距離で類似画像をまとめる。閾値の既定は 8。不正な画像が1件でもあれば全体を ok:false にする |
| selector-breakage-detector | #53 | 保存済みの fingerprint と現在の候補を比べ、壊れたものを返す。重みは tag 0.4・classes 0.3・path 0.3、閾値の既定は 0.6 |
| boilerplate-block-classifier | #49 | リンク密度・文字数・タグで、テキストブロックを本文・定型文・不明に分ける。判定理由を必ず返す |
| hydration-state-extractor | #56 | script 内の埋め込み状態（JSON として解析できるもの）だけを取り出す。JS は実行しない。本文の上限は既定 2 MiB |
| field-accuracy-metrics（追加） | #84 | `summarizeRun` で、精度の指標と出典の不整合から総合状態（ok・partial・failed）を返す |

### 44.1 判断の記録

- **重複の削除**: DOM の繰り返し検出を新設しかけましたが、既存の repeat-record-detector（#48）と役割が重なるため、新規分は削除しました。既存の部品を使います。
- **試験の実行形式**: 依頼のディレクトリ指定（`node --test <dir>/`）は、この環境の Node 22 では動きません。既存の部品と同じく、ファイル指定の glob（`test/*.test.mjs`）で実行します。
- **未実施**: 整形ツールは実行していません（リポジトリに整形の設定が見当たらないため）。独立レビューは、マージ前に行う予定です。

## 45. 新しい部品の実行経路への配線（フロー例）

第44節で追加した部品のうち、unit-normalizer を、フロー定義から実行できる最小の例にしました（`docs/examples/unit-normalize-flow.json`）。入力は1件の文字列で、normalize の1段だけです。

- 試験（`packages/host/test/unit-normalize-flow.test.mjs`）は、`runFlow` で実行し、「12 万円」が 120000 に変換されることを確かめます。
- フロー定義の参照は `flow.inputs.<名前>` と `nodes.<段>.outputs.<名前>` の形です（それ以外の形は解決段で拒否されます）。
- 残りの部品（rdfa-extractor など）の配線は、同じ形のフロー例を作る形で進めます。

## 46. 残りの部品の実行経路への配線（フロー例5件）

第45節の方式で、残りの新規部品5件を、フロー定義から `runFlow` で実行できるようにしました。各部品は、フロー例（`docs/examples/<名前>-flow.json`）と試験（`packages/host/test/<名前>-flow.test.mjs`）の組です。

| 部品 | 段（node） | 操作 | 出力 |
| --- | --- | --- | --- |
| rdfa-extractor（#47） | extract | extract_rdfa | items・truncated |
| image-similarity-matcher（#36） | match | match | groups |
| boilerplate-block-classifier（#49） | classify | classify_blocks | labels |
| selector-breakage-detector（#53） | detect | detect_breakage | breakage |
| hydration-state-extractor（#56） | extract | extract_hydration_states | states・errors |

- 各試験は、`runFlow` が成功し、段が succeeded になり、出力が期待どおりであることを確かめます。期待値は、部品のコードと sample.json から手計算した値です。
- hydration-state-extractor の sample.json は、操作を含むラッパーではなく `{ html, expected }` の形だったため、html を入力に入れました。
- 判断: フロー例は、部品ごとに1段だけの最小の形にしました（複数段の連結は、次の作業で扱います）。理由は、配線の正しさを段ごとに切り分けるためです。
- 未実施: `field-accuracy-metrics`（#84）の summarizeRun は、段の操作として公開されていないため、今回は配線していません。

## 47. 並列の基準の強制（batch.py の実装下限と終了の確認）

並列作業の基準（実装は1回の補充で8件以上）を、手順だけでなく道具で守らせます。

- **8件未満の宣言**: `batch.py start --size N` は、N が 8 未満なら `--shortfall` に根拠が無いと拒否します。根拠は、8つの種類（PRの処理・PRの作成・設計・実装・評価・Issueの確認・学習・試験の補強）すべてを確かめた内容です。
- **宣言に届かない終了**: `batch.py end` は、起動が宣言に届いていなければ拒否します。やむを得ず閉じる時だけ `--short-ok` に理由を書きます。
- **判断**: 基準の数字（8件）は、利用者の指示どおり下限にしました。上限（12件）は手順で示すだけで、道具では拒否しません。理由は、件数を超える起動まで止めると作業が止まるためです。
- **確認**: 状態の遷移（8未満で根拠なし拒否、根拠ありで開始、届かない終了の拒否、理由つき終了の成功、8件宣言で0件起動のまま終了の拒否）を、一時フォルダで手動に確かめました。

## 48. PR の着地を1コマンドにする（tools/pr_land.py）

PR の着地（CI の確認、マージ、同名ブランチの同期）を、手作業の組み合わせから道具にしました。

- **処理**: verify（ubuntu・windows）が終わるまで一定間隔で確かめます（上限は既定120分）。両方成功かつマージ可能な時だけ merge します。その後、同名のリモートブランチを main へ早送りで揃え、ローカルのブランチも main に合わせます。
- **止まる条件**: CI が失敗、時間切れ、マージ不可、PR が閉じている場合は、何もせず理由を出して止まります。
- **強制しない**: リモートの同名ブランチが main の祖先でない時は、強制 push が要るため止まります。
- **既にマージ済みの PR**: 同期だけを行います。前回までの「同名ブランチが古いまま」という止まりを防ぎます。
- **生成物**: `__pycache__/` を `.gitignore` に入れ、検査後の未追跡の表示を止めました。
- **判断**: 強制 push を道具に含めない理由は、他の作業のコミットを失わないためです。
- **確認**: マージ済みの PR 142 に対して実行し、同期が動くことを確かめました。

### 48.1 着地の道具の修正

- **現在のブランチを変えない**: 同期は、現在のブランチならそれだけを作り直し、別のブランチなら参照だけを main に向けます。前回は現在のブランチを main に作り直してしまい、コミットが別のブランチに入りました。
- **ローカルのコミットを守る**: ローカルの同名ブランチに main にないコミットがあれば、作り直さずに止まります。
- **一時的な unstable を待つ**: 確認の直後の mergeable_state が unstable の時は、少し待って読み直します（既定6回）。前回は一時的な状態で止まりました。

## 49. 段階の配分の変更（haiku 95% / sonnet 5% / opus 0%）

使用量が逼迫しているため、段階の配分を利用者の指定どおりに変えました。判定は `.claude/hooks/delegate_impl.py` の `TIER_SHARE` と `allowed_tiers` で行います。

- **配分**: haiku 95%・sonnet 5%・opus 0%。haiku は上限なし（従来どおり）です。
- **opus**: 配分が0なので、余裕の件数にも関わらず使えません。前回までの「余裕1件」を、0の段階には適用しないようにしました。
- **sonnet**: 5%を超えている間は使えません。使えない時は haiku で依頼し直します。
- **確認**: 現在の台帳（haiku 164・sonnet 32・opus 2）では、haiku だけが使えます。haiku が約600件を超えると、sonnet が再び使えるようになります。
- **判断**: 5%は利用者の指定どおりにし、拒否の理由を台帳の件数から計算する方式は変えませんでした。

## 50. 標準フロー例の追加（ロードマップC）とフロー雛形の道具

ロードマップCの「標準フローと改変例」を、既存の部品を使う例として7件追加しました。あわせて、フロー例の雛形を作る道具を追加しました（`tools/flow_template.py`）。

| フロー例 | 部品 | 段（node） | 出力 |
| --- | --- | --- | --- |
| site-search-flow | site-search-url-builder | build | search_url |
| search-planner-flow | search-planner | plan | allocations |
| selection-combiner-flow | selection-combiner | combine | selection |
| profile-validator-flow | profile-validator | check | valid など4件 |
| download-pacing-flow | download-pacing | pace | pacing |
| output-writer-flow | output-writer | render | output |
| domain-policy-flow | domain-policy-filter | filter | kept・rejected |

- 各試験は `runFlow` が成功し、段が succeeded で、出力が期待どおりであることを確かめます。
- 判断: 入力値は、部品の `sample.json` が無いものはフロー例に直接書きました。部品の値と一致させるため、後で `sample.json` を作る時は、フロー例と試験の期待値を合わせて直します。
- 雛形の道具（`tools/flow_template.py`）: 部品のマニフェストから、入力の名前と仮の値、段、出力の雛形を作ります。試験（`tools/test/flow_template_test.py`）は 9 件成功しています。

**既知の制限（次の作業で直す）**
- 雛形の出力は `result` に固定しています。`extract_rdfa` のように別名の出力を持つ操作では、生成した参照が解決しません。操作ごとの出力名を読む形に直します。
- 部品フォルダの `sample.json` が無いもの（selection-combiner・output-writer・domain-policy-filter・profile-validator・search-planner・download-pacing）は、次に作ります。

## 51. 部品の sample.json の追加・雛形の出力名・フロー例の検査道具

この節は、第50節の既知の制限を直した次の作業の記録です。

- **sample.json の追加**: search-planner・selection-combiner・profile-validator・download-pacing・output-writer・domain-policy-filter の6部品に、`sample.json` を追加しました。値はフロー例の `flow.inputs` と一致させています。
- **雛形の出力名**: `tools/flow_template.py` は、操作の出力定義ごとに `nodes.<段id>.outputs.<名前>` を参照するようにしました。定義が無い時だけ `result` に戻します。
- **フロー例の検査**: `tools/check_flow_examples.py` は、`docs/examples` の JSON を、実行せずに検査します。必須キー、段 id の重複、未知の部品、`$ref` の形と参照先を確かめます。

判断: 出力名の存在と段の実行順（前方参照）は、この道具では見ません。実行時の検証（runFlow の試験）に任せます。理由は、出力名の照合にはマニフェストの読み込みが要り、道具を重くするためです。

既知の制限: 雛形の出力の型や必須の区別は反映していません。
