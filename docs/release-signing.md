# 配布成果物の署名・出所証明（Issue #78）

[目次](README.md) · [セキュリティ脅威モデル](developer/reliability/security-threat-model.md) · [受入・公開ゲート](developer/reliability/acceptance.md) · [検証プロトコル](developer/reliability/verification-protocol.md)

**目的：** 利用者へ渡す配布バイナリ・アーカイブ・インストーラーの真正性（誰のどのワークフローから生成されたか、改ざんされていないか）を検証できるようにする。
**状態：設計案。実装は未着手。** 署名・attestationの仕組みは、現時点のリポジトリには存在しない（[現状](#2-現状)）。
**最終確認日：** 2026-12-24
**関連文書：** [セキュリティ脅威モデル](developer/reliability/security-threat-model.md)（release → 利用者端末の境界）、[検証プロトコル](developer/reliability/verification-protocol.md)（T5・A-S14）、[Issue #78](https://github.com/tomiya7688/Open_scraping/issues/78)

**要約：** 最初に GitHub Artifact Attestation（`actions/attest-build-provenance`）を、リリース用ワークフローで生成する全ての最終成果物に付ける。長期の署名鍵は作らず、GitHub Actions のOIDCによる短期証明書を使う。OS固有の署名（Windows の Authenticode、macOS の notarization）は、配布形態（インストーラーの種類と公開経路）が決まってから追加する。秘密鍵・証明書・パスワードは GitHub の Actions シークレットまたは外部の鍵管理に置き、リポジトリには入れない。Attestation は「どこで作られたか」を示すだけで、成果物が安全に動くことを示さない。

---

## 1. 目的

### 1.1 目的

- 配布する成果物（実行ファイル、ZIP、TAR.GZ、将来のインストーラー等）を、利用者が公式リリースと照合できるようにする。
- 照合は SHA-256 の一致だけでなく、署名または attestation による出所の検証で行う。checksum だけでは、配布元が差し替えた成果物を判定できないため採用しない。
- 未署名・検証不能な成果物は、新規の公開リリースに含めない。Issue #78 は P0（Stop the line）として扱う。

### 1.2 範囲

| 含む | 含まない |
| --- | --- |
| リリース用ワークフローが生成する最終成果物（ユーザーへ渡るファイル）の attestation と SHA-256 | 通常の CI（`ci.yml`）の検証結果への署名 |
| 成果物の検証手順（利用者向け文書）と CI での検証ゲート | 実行時の隔離・権限の証明（それは [セキュリティ脅威モデル](developer/reliability/security-threat-model.md) の範囲） |
| OS 固有の署名（Authenticode、Developer ID、notarization）の方式比較と段階計画 | 証明書の購入・Apple 開発者登録など、組織的な手続き（利用者または管理者が行う） |
| 将来の Android（APK/AAB）、container、npm 等の扱いの方針 | 現時点の実装（配布形態が未決定のため） |

### 1.3 非目的

- 署名があることを、動作の安全性・サンドボックスの有効性・秘密の保護の証明とはみなさない（[脅威モデル](developer/reliability/security-threat-model.md) と同じ立場）。
- 過去に配布された成果物の遡及的な署名は、本設計の完了条件に含めない。現行の公開成果物がないことを [現状](#2-現状) で確認する。

---

## 2. 現状

確認できた事実と、確認できなかった事実を分けて記載します。

| 項目 | 状態 | 根拠 |
| --- | --- | --- |
| ワークフローの種類 | `ci.yml` の1本のみ。リリース・配布用のワークフローはない | `.github/workflows/` の一覧（REST API で確認） |
| `ci.yml` の内容 | `push`（main）・`pull_request`・手動で起動。`ubuntu-24.04` と `windows-2025` の matrix で `npm install`、`npm run verify`、`node scripts/check-reliability-design.mjs` を実行する | `.github/workflows/ci.yml` |
| 成果物のアップロード・attestation | ない（`upload-artifact`、`attest` 系の記述なし） | `ci.yml` の内容 |
| 署名の仕組み | リポジトリ内に署名・証明書・鍵の記述はない（`cosign`、`Authenticode`、`notariz` 等を検索して未検出） | `rg` による検索 |
| package.json の build 系 | `npm run build` は、ワークスペースの `contracts` → `core` → `host` → `api-client` → `cli` → `gui` の順で `build` を呼ぶ。配布パッケージを作る script（インストーラー生成、アーカイブ生成）はない | ルートの `package.json` の `scripts.build` |
| 配布用の packaging 設定 | `apps/cli` と `apps/gui` の `package.json` は `"private": true` で、`bin`・配布用の設定は見当たらない。`apps/gui` の実行形態（デスクトップシェルの有無）は未確認 | `apps/*/package.json` |
| GitHub Releases | 0件（REST API で確認した時点） | `gh api repos/.../releases` |
| Issue #78 | open、ラベルなし、最終更新 2026-10-23。P0 として、成果物種別ごとの確認項目を列挙している | REST API で本文を確認 |
| 現行の公開成果物 | 確認できた範囲ではなし。ただし、リリース以外の経路（直接の共有等）で配布していないかは未確認 | Releases 0件、利用者の配布状況は本リポジトリからは分からない |

**未確認：** 組織・個人の設定で Actions の OIDC や attestation が有効か（リポジトリ設定の確認が必要）、リポジトリのシークレットの登録状況、将来のデスクトップ配布（GUI のシェル）の方式。

---

## 3. 比較

### 3.1 候補

| 案 | 内容 |
| --- | --- |
| (a) GitHub Artifact Attestation | `actions/attest-build-provenance` で、ワークフローが生成した成果物の出所（リポジトリ・ワークフロー・コミット）を Sigstore 系の仕組みで記録する。検証は `gh attestation verify` を使う |
| (b) 個別の署名（cosign 等） | `cosign sign-blob` で成果物ごとに署名する。鍵ベース（長期鍵）とキーレス（OIDCによる短期証明書）がある |
| (c) OS 固有の署名 | Windows は Authenticode（コードサイニング証明書とタイムスタンプ）、macOS は Developer ID による codesign と notarization。Android は release 用の署名鍵 |

### 3.2 比較表

| 観点 | (a) Artifact Attestation | (b) cosign 等 | (c) OS 固有の署名 |
| --- | --- | --- | --- |
| 何を証明するか | 成果物のダイジェストが、どのリポジトリ・ワークフロー・コミットで作られたか（provenance） | 成果物のダイジェストに対して、署名者（鍵または OIDC の identity）が署名したこと | OS の署名者（発行者）が、ファイルへの署名を行ったこと。OS が実行時に検証する |
| 利点 | 追加ツールが少ない。長期の鍵を持たない。GitHub の検証コマンドで確認できる | 任意の成果物（ZIP、SHA256SUMS、wheel 等）に同じ方式を使える。キーレスなら長期鍵が不要 | 利用者の OS がそのまま検証し、警告（SmartScreen、Gatekeeper）の対象になる |
| 欠点 | 検証には GitHub 上の attestation の参照が必要。OS の警告には効かない | 鍵ベースだと鍵の管理が必要。キーレスでも検証時の identity 指定が必要。OS の警告には効かない | 証明書・Apple 開発者プログラム等の費用と手続きが要る。署名を行う環境（証明書、HSM、Mac）が必要。自動化の難易度が高い |
| 必要な秘密情報 | 不要（ワークフローの OIDC トークンと `attestations: write` 権限のみ） | キーレスなら不要。鍵ベースなら秘密鍵またはKMS の権限を CI シークレットに置く | Windows：証明書（PFX 等）とパスワード、またはクラウド HSM の認証情報。macOS：Developer ID 証明書、notarization 用の Apple の認証情報（App Store Connect の API キー等） |
| 利用者の追加手順 | 検証コマンドを実行する（`gh` が必要） | 検証コマンドを実行する（`cosign` が必要） | 通常は不要（OS が検証する） |
| 実装の場所 | `release.yml`（リリース用）のみ | `release.yml` の署名 step | インストーラー生成の後段（配布形態に依存） |

### 3.3 補足

- (a) と (b) は、どちらも「成果物のダイジェストに対する証明」である。アーカイブ自体を対象にする点は、Issue #78 の「archive ファイル自体も署名・attestation 対象にする」と一致する。
- (c) は利用者の画面での信頼に関わるが、配布形態（どのインストーラーを作るか）が未決定であるため、現時点では対象を選べない。
- OS 固有の署名は、(a)/(b) の代わりではなく追加になる。

---

## 4. 決定

### 4.1 採用

**(a) GitHub Artifact Attestation を、リリース用ワークフローで生成する全ての最終成果物へ先に適用する。** 併せて SHA-256 の一覧（`SHA256SUMS`）を生成し、一覧自体も attestation の対象にする。(c) は配布形態が決まった後に、形態ごとに追加する。(b) は、(a) で対象外になる成果物（Attestation が使えない配布先）が出た時だけ採用する。

### 4.2 理由

1. 長期の秘密鍵を作らず、OIDC の短期証明書で署名・証明できる。リポジトリにも CI のシークレットにも鍵を置かずに済む。
2. 追加のツールや証明書の契約が要らず、現在のリポジトリに配布ワークフローを1本足すだけで始められる。
3. OS の警告を消す効果はないが、Issue #78 の完了条件（最終成果物の真正性を検証できる）を満たす最小の手段である。
4. (c) は配布形態が未決定のため、今決めると不要な証明書の手続きを先に行うことになる。

### 4.3 秘密情報の扱い

- 秘密鍵、PFX、keystore、API キー、パスワードを、リポジトリ・コミット・PR・Issue・ログへ入れない。
- (a) は長期の秘密を使わない。ワークフローには `id-token: write`、`attestations: write`、`contents: read` のうち必要なものだけを与える（実装時に公式文書で権限名を再確認する）。
- (c) で必要になる証明書は、GitHub の環境（environment）保護付きのシークレットに置き、承認者を指定した環境からのみ読めるようにする。
- シークレットの名前・登録状況は、本文書と PR に値を書かず、存在の有無だけを記録する。
- 署名されていない・検証できない成果物は、`release.yml` の公開 step で止める（release の失敗を成功として扱わない）。

### 4.4 却下

- 長期の鍵ペアを生成して CI のシークレットに置く方式（b の鍵ベース）：当面は鍵の保管と更新の負担が増えるため、キーレスを優先する。
- 自己署名の Authenticode 証明書による一般配布：Windows の警告を消せず、Issue #78 も一般公開の最終解として認めていないため採用しない。
- checksum（SHA-256）だけの公開：改ざんされた成果物と一覧を同時に差し替えられるため、真正性の根拠にならない。

---

## 5. 段階的な実装計画

| 段階 | 内容 | 完了条件 |
| --- | --- | --- |
| S0 | 配布する成果物の種類を一覧化する（実行ファイル、ZIP、TAR.GZ、`SHA256SUMS`、将来の installer）。配布先（GitHub Releases のみか）を決める | 一覧が本文書または `docs/developer/reliability/` の対応表に入り、対象外の理由が書かれている |
| S1 | `release.yml` を追加する。タグ push または手動起動で、`npm run build` の後にアーカイブを作り、SHA-256 を計算し、各成果物に attestation を付ける | テスト用のタグ（またはブランチ上の手動起動）で成果物と attestation が生成され、ワークフローが成功する |
| S2 | CI の検証ゲートを追加する。公開前に、各成果物について `gh attestation verify` を実行し、`sha256sum -c` で一覧と一致することを確認する | 検証が成功した時だけ公開 step に進む。検証が失敗した場合はリリースを作らない |
| S3 | 利用者向けの検証手順を文書化する（README またはリリースノートのテンプレート） | 手順の通りに実行して成功する。手順にはダウンロード元と成果物名を具体的に書く |
| S4 | 配布形態（インストーラー）が決まった後に、(c) の署名を追加する。Windows は Authenticode とタイムスタンプ、macOS は Developer ID と notarization を、形態ごとに設計書を更新して追加する | 形態ごとに、署名の検証（Windows の署名確認、macOS の `spctl` 相当の検証）が CI で成功する。費用と手続きは利用者が決定し、本書に記録する |
| S5 | 既存の公開成果物（現時点でなし）と、今後の成果物の対応状況を確認する | 公開された成果物がある場合、その署名状況を表で記録する。ない場合は「なし」と記録する |

**実装時の注意：** S1 のワークフローは、`main` へのマージ後に、テスト用のタグ（または手動起動）で一度動かしてから、公開用のタグを使う。テスト用の成果物は公開しない。

---

## 6. 受け入れの確認方法

### 6.1 ワークフローの成功

- `release.yml` の実行が成功し、ログに「成果物ごとの attestation 生成」と「`sha256sum -c` の成功」が出ていること。
- 検証 step の終了コードが 0 であること。

### 6.2 attestation の検証コマンド

利用者と CI は、同じ形式で検証する（`<owner>/<repo>` はリポジトリの値を使う）。

```bash
# 成果物のファイル名は実際のリリースに合わせる
gh attestation verify ./open-scraping-example.tar.gz --repo <owner>/<repo>
sha256sum -c SHA256SUMS
```

- 期待値：`gh attestation verify` が終了コード 0 で、対象のリポジトリとワークフローが表示されること。`sha256sum -c` が全て `OK` であること。
- 改ざんの検出：検証対象のファイルを1バイト変えたコピーで実行し、`gh attestation verify` が失敗すること（終了コードが 0 以外）。これを CI の試験にも入れる。

### 6.3 この環境で検証できない点

- GitHub Actions の実行、OIDC による証明書の発行、attestation の保存と検索は、本環境（Claude Code のクラウドセッション）からは実行できない。GitHub の GraphQL は利用できず、REST API の読み取りのみ確認した。
- Windows の Authenticode 署名、macOS の Developer ID と notarization は、証明書・Apple の認証情報が必要なため、本環境では検証できない。
- 利用者の OS での警告表示（SmartScreen、Gatekeeper）は、実機での確認が必要。

---

## 7. 未決事項

| 項目 | 本文書での扱い | 決める人・時期 |
| --- | --- | --- |
| 配布形態（ZIP、installer、デスクトップシェルの有無） | (a) を先行し、(c) は形態決定後とする | 配布形態を決める時。判断はこの文書の更新で記録する |
| GitHub Releases 以外の配布経路 | 未決。公開経路を増やす場合は、同じ検証手順を適用する | 配布経路を追加する時 |
| 最終成果物の対象範囲（npm パッケージ、container image、Python wheel 等） | 利用する配布形態が決まるまで対象外。増やす時は Issue #78 の該当項目を同じ方式で適用する | 対象を増やす時 |
| Authenticode 証明書の調達（商用の証明書、クラウド HSM 等） | 費用と手続きを伴うため、利用者（管理者）が決める。本文書では選ばない | 利用者（管理者） |
| Apple の開発者登録と notarization の認証情報 | 同上 | 利用者（管理者） |
| 既存の公開成果物の遡及的な扱い | 現時点では公開がないため、S5 で再確認する | S5 の時点 |

**本文書で決めた事項**：(a) を先に適用する順序、キーレスを優先すること、長期鍵を CI に置かないこと、attestation の対象を最終成果物と `SHA256SUMS` にすること。これらは、利用者へ相談せずに最善の案として決めた内容であり、配布形態の決定によって更新する。

---

## 8. 参考

- Issue #78（配布物の真正性）：[GitHub Issue](https://github.com/tomiya7688/Open_scraping/issues/78)
- GitHub Artifact Attestations の利用方法：[GitHub Docs](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations)（脅威モデルと同じ参照先。権限名と検証コマンドは実装時に再確認する）
- 脅威モデルの release 境界：[セキュリティ脅威モデル](developer/reliability/security-threat-model.md)
