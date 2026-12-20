# DASH MPD 解析（開発版 v0.1）

取得済みの DASH MPD（XML 文字列）から、Representation の `id`・`bandwidth`・`codecs`・セグメント数を取り出す内製部品です。既存の `media-manifest` は width・height・mimeType を返すだけで、codecs とセグメント数を返せないため、本部品を新設しました。

## 要約

- 入力は `mpd`（UTF-8 で 256KiB 以下の XML 文字列）です。出力は `representations` です。
- 通信・ファイル読込・ファイル書込はありません（Node 標準ライブラリのみ）。
- `ContentProtection` を含む MPD は `encrypted` で失敗します。DRM の回避は行いません。

## 仕様

- `parseMpd(mpd)`（`dash-mpd-parser.mjs`）は純粋関数です。成功は `{ ok: true, value }`、失敗は `{ ok: false, reason }` を返し、例外は投げません。
- XML コメントは判定の前に取り除きます。
- `codecs` は Representation に無ければ、外側の AdaptationSet の値を使います。
- `segment_count` は次の順に求めます。
  - SegmentTimeline があれば、各 `S` の `1 + r` の合計。`r` が負の場合は `null`。
  - SegmentList があれば SegmentURL の数。
  - SegmentTemplate のみ（期間からの算出が必要）は `null`。
  - セグメント指定が無い場合（BaseURL のみ、SegmentBase）は単一ファイルとして `1`。
- Representation に指定が無い場合は、AdaptationSet の SegmentTemplate 等を使います。

## 出力

```json
{ "representations": [{ "id": "v1", "bandwidth": 1000000, "codecs": "avc1.42c01e", "segment_count": 3 }] }
```

## 失敗コード（reason）

`invalid_input`（文字列でない）、`mpd_too_large`（256KiB 超）、`invalid_manifest`（MPD ルートや Representation が無い）、`encrypted`（ContentProtection あり）。

## Operation

- `parse_mpd`：入力 `mpd`、出力 `representations`。

## 既知の制限

- 名前空間の接頭辞付き要素（`mpd:Representation` など）は対象外です。
- XML の完全な解析は行わず、正規表現で必要な要素だけを読みます。
- AdaptationSet の指定は、その Representation の閉じタグまでに読んだ分だけを使います。
- Host への登録（`components/_shared/test/host-invoke.test.mjs` の SAMPLES など）は、この部品の検査に必要な最小限のみです。

## テスト

`node --test components/dash-mpd-parser/test/*.test.mjs`
