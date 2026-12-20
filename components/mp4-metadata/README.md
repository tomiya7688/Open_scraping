# MP4 メタデータ読取部品（開発版 v0.1）

MP4（ISO BMFF）の箱（box）を読み、brand・再生時間・トラックの幅と高さを取り出す部品です。Issue #39 相当の内製部品です。

## 仕様

- 外部ライブラリは使わず、Node の標準ライブラリのみ使います。ネットワークやファイルへの書込みはしません。
- 入力は base64 のバイト列（JSON-RPC の `data_base64`）です。ファイル全体でなくても構いません。読むのは渡された範囲だけです。
- 箱のサイズは 32bit、`1` の場合は 64bit の largesize、`0` の場合は親の終端までとして扱います。`uuid` 型は拡張型の 16 バイトを含みます。
- 映像・音声データ（`mdat` など）の中身は読みません。サイズで読み飛ばします。
- 不正な入力は例外にせず `{ ok: false, reason }` で返します。shim はこれを `failed` の結果にし、`reason` をエラーコードにします。

### operation

| operation | 入力 | 出力 `metadata` |
| --- | --- | --- |
| `read_mp4_metadata` | `data_base64` | `{ brands, duration_seconds, tracks }` |

- `brands`: 最初の `ftyp` の major brand と compatible brand の一覧（重複は除き、major brand が先頭）
- `duration_seconds`: 最初の `moov/mvhd` の duration ÷ timescale（秒、number）。無ければ `null`
- `tracks`: `trak/tkhd` ごとの `{ width, height }`（整数部分）。順序は入力どおり

### 失敗理由（reason）

`input_not_bytes`、`missing_data_base64`、`invalid_base64`、`empty_input`、`truncated_box_header`、`invalid_box_size`、`box_out_of_range`、`box_nesting_too_deep`、`unsupported_box_version`、`invalid_ftyp`、`invalid_mvhd`、`invalid_tkhd`、`invalid_timescale`

## 制限

- `moov` と `trak` だけを再帰して読みます。`mdia` などの他の親箱の中は読みません。
- `tkhd` の幅と高さは 16.16 固定小数点の整数部分だけを返します。
- `trak` に `tkhd` が無い場合は、そのトラックを一覧に入れません。
- duration が 2^53 を超える場合は number の精度が落ちます。
- 入力が途中で切れて箱が範囲を超える場合（部分ダウンロードの `moov` など）は `box_out_of_range` で失敗します。
