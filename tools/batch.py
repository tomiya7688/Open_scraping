"""並列作業の件数を宣言・確認・終了する補助コマンド（標準ライブラリのみ）。

使い方:
  python3 tools/batch.py start --size N --reason "内容" [--shortfall "根拠"]
                                                         : N 件のバッチを宣言する。N が 8 未満なら --shortfall で、候補が 8 件に届かない根拠が必要
  python3 tools/batch.py end [--short-ok "理由"]          : バッチを閉じる。宣言より少ない起動で閉じるには --short-ok の理由が必要
  python3 tools/batch.py status                          : 今のバッチの状態を表示する

状態は .claude/state/batch.json に保存する（git 管理外）。
フック .claude/hooks/delegate_impl.py が同じファイルを読み、宣言の無い Agent 起動を拒否する。宣言の件数は目安の下限で、超えても拒否しない。
終了コード: 0=成功 / 2=引数または状態ファイルの不正。
"""

import argparse
import json
import os
import sys
import tempfile

# 並列作業の目安の件数。これ未満で宣言する場合は理由が必要
DEFAULT_SIZE = 8
# 状態ファイル（プロジェクト直下の相対パス）
BATCH_RELATIVE = os.path.join(".claude", "state", "batch.json")
# 入力や状態の不正を表す終了コード
EXIT_ERROR = 2
# 宣言した件数を起動せずに閉じる時の理由の最低限の長さ（空白だけの理由を防ぐ）
MIN_REASON_CHARS = 4
NO_BATCH_TEXT = "バッチ無し"


# {
#   "責務": {"project_root": "状態ファイルの基準となるプロジェクトのフォルダを返す"},
#   "処理": ["CLAUDE_PROJECT_DIR があればそれを使う", "無ければこのファイルの親の親（リポジトリ直下）を使う"],
#   "引数": {},
#   "戻り値": {"root": "プロジェクトのフォルダ"}
# }
def project_root():
    env = os.environ.get("CLAUDE_PROJECT_DIR")
    if env:
        return env
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


# {
#   "責務": {"state_path": "状態ファイルの実体パスを求める"},
#   "処理": ["プロジェクトのフォルダに BATCH_RELATIVE を結合する"],
#   "引数": {"root": "プロジェクトのフォルダ"},
#   "戻り値": {"path": "状態ファイルのパス"}
# }
def state_path(root):
    return os.path.join(root, BATCH_RELATIVE)


# {
#   "責務": {"is_int": "値が整数かを判定する（bool は整数としない）"},
#   "処理": ["bool を除外してから int かを調べる"],
#   "引数": {"value": "調べる値"},
#   "戻り値": {"ok": "整数なら True"}
# }
def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


# {
#   "責務": {"read_state": "バッチの状態ファイルを読んで検査する"},
#   "処理": ["ファイルが無ければ None を返す", "JSON として読む", "declared は 1 以上の整数、launched は 0 以上の整数、reason は文字列か確かめる"],
#   "引数": {"path": "状態ファイルのパス"},
#   "戻り値": {"state": "{declared, launched, reason} の辞書。無ければ None"},
#   "エラー": {"ValueError": "読めない、または形が正しくない場合"}
# }
def read_state(path):
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            raw = json.load(handle)
    except (OSError, ValueError) as error:
        raise ValueError("状態ファイルを読めません（" + str(error) + "）")
    if not isinstance(raw, dict):
        raise ValueError("状態ファイルの形が正しくありません")
    declared = raw.get("declared")
    launched = raw.get("launched")
    reason = raw.get("reason", "")
    if not is_int(declared) or declared < 1:
        raise ValueError("declared は 1 以上の整数にしてください")
    if not is_int(launched) or launched < 0:
        raise ValueError("launched は 0 以上の整数にしてください")
    if not isinstance(reason, str):
        raise ValueError("reason は文字列にしてください")
    return {"declared": declared, "launched": launched, "reason": reason}


# {
#   "責務": {"write_state": "バッチの状態ファイルを書き換える"},
#   "処理": ["親フォルダを作る", "一時ファイルに書く", "os.replace で差し替える"],
#   "引数": {"path": "状態ファイルのパス", "state": "書く内容の辞書"},
#   "戻り値": {},
#   "副作用": {"file": "状態ファイルを置き換える"}
# }
def write_state(path, state):
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".batch-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(state, handle, ensure_ascii=False)
        os.replace(tmp, path)
    except Exception:
        # 失敗した一時ファイルは残さず、例外は呼び出し側へ任せる
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


# {
#   "責務": {"parse_size": "--size の値を正の整数として読む"},
#   "処理": ["整数に変換できるかを調べる", "1 以上かを調べる"],
#   "引数": {"text": "コマンドラインの値"},
#   "戻り値": {"size": "読めた件数"},
#   "エラー": {"ArgumentTypeError": "整数でない、または 1 未満の場合"}
# }
def parse_size(text):
    try:
        size = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError("--size は整数で指定してください（指定値: " + text + "）")
    if size < 1:
        raise argparse.ArgumentTypeError("--size は 1 以上の整数で指定してください（指定値: " + text + "）")
    return size


# {
#   "責務": {"cmd_start": "件数を宣言して新しいバッチを開始する"},
#   "処理": ["8 未満なら --shortfall に、候補が 8 件に届かない根拠が書かれているか確かめる", "開いたバッチが残っていないか確かめる", "状態ファイルに宣言を書く"],
#   "引数": {"size": "宣言する件数", "reason": "バッチの内容", "shortfall": "8 未満で宣言する根拠"},
#   "戻り値": {"code": "終了コード（成功 0、拒否 2）"},
#   "副作用": {"file": "状態ファイルを作る"}
# }
def cmd_start(size, reason, shortfall=""):
    if size < DEFAULT_SIZE and len(shortfall.strip()) < MIN_REASON_CHARS:
        print(
            "実装の並列は " + str(DEFAULT_SIZE) + " 件が基準です。"
            "それより少なく宣言するには --shortfall で、候補が " + str(DEFAULT_SIZE) + " 件に届かない根拠を書いてください。",
            file=sys.stderr,
        )
        return EXIT_ERROR
    path = state_path(project_root())
    try:
        current = read_state(path)
    except ValueError as error:
        print("状態ファイルが壊れています: " + str(error), file=sys.stderr)
        print("end で閉じてから、開始し直してください。", file=sys.stderr)
        return EXIT_ERROR
    if current is not None and current["launched"] < current["declared"]:
        print(
            "開いたバッチが残っています（宣言 "
            + str(current["declared"])
            + " 件、起動 "
            + str(current["launched"])
            + " 件）。end で閉じてから開始してください。",
            file=sys.stderr,
        )
        return EXIT_ERROR
    write_state(path, {"declared": size, "launched": 0, "reason": reason, "shortfall": shortfall.strip()})
    print("バッチを開始しました: 宣言 " + str(size) + " 件")
    return 0


# {
#   "責務": {"cmd_status": "今のバッチの状態を表示する"},
#   "処理": ["状態ファイルが無ければ「バッチ無し」と表示する", "壊れていれば理由を表示して拒否する", "宣言・起動の件数と理由を表示する"],
#   "引数": {},
#   "戻り値": {"code": "終了コード（表示できれば 0、壊れていれば 2）"}
# }
def cmd_status():
    path = state_path(project_root())
    try:
        current = read_state(path)
    except ValueError as error:
        print("状態ファイルが壊れています: " + str(error), file=sys.stderr)
        return EXIT_ERROR
    if current is None:
        print(NO_BATCH_TEXT)
        return 0
    print(
        "宣言 "
        + str(current["declared"])
        + " 件 / 起動 "
        + str(current["launched"])
        + " 件 / 理由: "
        + (current["reason"] or "（なし）")
    )
    return 0


# {
#   "責務": {"cmd_end": "バッチを閉じて状態ファイルを削除する。宣言した件数を起動せずに閉じることを防ぐ"},
#   "処理": ["状態ファイルが無ければ「バッチ無し」と表示する", "壊れた状態ファイルは回復のため削除する", "起動が宣言に届いていて --short-ok が無ければ拒否する", "届いていない理由を --short-ok に書いた場合だけ閉じる"],
#   "引数": {"short_ok": "宣言に届かないまま閉じる理由（任意）"},
#   "戻り値": {"code": "終了コード（閉じれば 0、拒否は 2）"},
#   "副作用": {"file": "状態ファイルを削除する"}
# }
def cmd_end(short_ok=""):
    path = state_path(project_root())
    if not os.path.exists(path):
        print(NO_BATCH_TEXT)
        return 0
    try:
        current = read_state(path)
    except ValueError as error:
        # 壊れた状態は宣言無しと同じ扱いになるため、閉じる操作で取り除けるようにする
        print("壊れた状態ファイルを削除しました: " + str(error))
        os.remove(path)
        return 0
    if current["launched"] < current["declared"]:
        if len(short_ok.strip()) < MIN_REASON_CHARS:
            print(
                "宣言 "
                + str(current["declared"])
                + " 件に対して起動 "
                + str(current["launched"])
                + " 件です。残りを起動してから閉じてください。"
                + "やむを得ず閉じるなら --short-ok に理由を書いてください。",
                file=sys.stderr,
            )
            return EXIT_ERROR
        print("宣言に届かずに閉じます（理由: " + short_ok.strip() + "）")
    os.remove(path)
    print("バッチを閉じました。")
    return 0


# {
#   "責務": {"main": "コマンドラインを読み、対応する副コマンドを実行する"},
#   "処理": ["副コマンドの引数を解析する", "start・status・end のいずれかに振り分ける"],
#   "引数": {},
#   "戻り値": {"code": "終了コード"}
# }
def main():
    parser = argparse.ArgumentParser(description="並列作業の件数を宣言・確認・終了します。")
    sub = parser.add_subparsers(dest="command", required=True)
    start = sub.add_parser("start", help="件数を宣言してバッチを開始する")
    start.add_argument("--size", type=parse_size, required=True, help="宣言する件数（1 以上の整数）")
    start.add_argument("--reason", default="", help="バッチの内容")
    start.add_argument("--shortfall", default="", help="8 未満で宣言する場合の、候補が足りない根拠")
    sub.add_parser("status", help="今のバッチの状態を表示する")
    end = sub.add_parser("end", help="バッチを閉じる")
    end.add_argument("--short-ok", default="", help="宣言に届かないまま閉じる場合の理由")
    args = parser.parse_args()
    if args.command == "start":
        return cmd_start(args.size, args.reason, args.shortfall)
    if args.command == "status":
        return cmd_status()
    return cmd_end(args.short_ok)


if __name__ == "__main__":
    sys.exit(main())
