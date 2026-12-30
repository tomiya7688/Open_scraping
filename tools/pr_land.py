"""PR を一つのコマンドで着地させる補助（標準ライブラリのみ）。

使い方:
  python3 tools/pr_land.py <PR番号> [--timeout-min N] [--check-only]

処理:
  1. PR の先頭コミットの verify（ubuntu・windows）が終わるまで、一定間隔で確かめる（上限つき）。
  2. 両方成功、かつマージ可能な時だけ merge する。失敗なら何もせず理由を出す。
  3. 同名のリモートブランチを main へ早送りで揃え、ローカルのブランチも main に合わせる（強制 push はしない）。

終了コード: 0=着地または確認済み / 1=CI 失敗・時間切れ・マージ不可 / 2=引数の誤り
"""

import argparse
import json
import subprocess
import sys
import time

REPO = "tomiya7688/Open_scraping"
# verify ジョブの名前の接頭辞（CI の必須確認）
VERIFY_PREFIX = "verify"
# 確認の間隔（秒）。長い待機は背景実行で行い、前景の sleep は使わない
POLL_SECONDS = 20
# mergeable_state が unstable の時に読み直す回数（一時的な状態を誤って止めないため）
MERGE_STATE_RETRIES = 6
EXIT_OK = 0
EXIT_FAIL = 1
EXIT_ARG = 2


# {
#   "責務": {"run": "外部コマンドを実行し、標準出力を返す"},
#   "処理": ["コマンドを実行する", "失敗したら終了コードと標準エラーを含めて例外を出す"],
#   "引数": {"args": "コマンドと引数の並び"},
#   "戻り値": {"out": "標準出力の文字列"},
#   "エラー": {"RuntimeError": "コマンドが失敗した場合"}
# }
def run(args):
    proc = subprocess.run(args, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(" ".join(args) + " が失敗しました: " + proc.stderr.strip())
    return proc.stdout


# {
#   "責務": {"pr_info": "PR の状態と先頭コミットを取得する"},
#   "処理": ["gh api で PR を読む", "状態・マージ済み・マージ可能性・先頭SHA・ブランチ名を取り出す"],
#   "引数": {"number": "PR 番号"},
#   "戻り値": {"info": "状態を表す辞書"}
# }
def pr_info(number):
    data = json.loads(run(["gh", "api", "repos/" + REPO + "/pulls/" + str(number)]))
    return {
        "state": data["state"],
        "merged": data["merged"],
        "mergeable_state": data.get("mergeable_state"),
        "sha": data["head"]["sha"],
        "branch": data["head"]["ref"],
    }


# {
#   "責務": {"verify_status": "先頭コミットの verify ジョブの結果を一覧にする"},
#   "処理": ["check-runs を読む", "verify で始まる名前だけを残す", "名前と状態・結論の組にする"],
#   "引数": {"sha": "先頭コミットの SHA"},
#   "戻り値": {"jobs": "名前から (状態, 結論) への辞書"}
# }
def verify_status(sha):
    data = json.loads(run(["gh", "api", "repos/" + REPO + "/commits/" + sha + "/check-runs"]))
    jobs = {}
    for run_item in data.get("check_runs", []):
        name = run_item.get("name", "")
        if name.startswith(VERIFY_PREFIX):
            jobs[name] = (run_item.get("status"), run_item.get("conclusion"))
    return jobs


# {
#   "責務": {"wait_verify": "verify が全て終わるまで待つ（上限つき）"},
#   "処理": ["一定間隔で verify を確かめる", "全て終わるか上限に達したら結果を返す"],
#   "引数": {"sha": "先頭コミットの SHA", "timeout_min": "上限の分"},
#   "戻り値": {"jobs": "最後に確かめた verify の結果", "timed_out": "上限に達したら True"}
# }
def wait_verify(sha, timeout_min):
    deadline = time.time() + timeout_min * 60
    while True:
        jobs = verify_status(sha)
        pending = [name for name, (state, _) in jobs.items() if state != "completed"]
        if jobs and not pending:
            return {"jobs": jobs, "timed_out": False}
        if time.time() >= deadline:
            return {"jobs": jobs, "timed_out": True}
        time.sleep(POLL_SECONDS)


# {
#   "責務": {"local_branch_exists": "ローカルに同名のブランチがあるかを確かめる"},
#   "処理": ["refs/heads の参照を調べる"],
#   "引数": {"branch": "ブランチ名"},
#   "戻り値": {"exists": "ローカルにあれば True"}
# }
def local_branch_exists(branch):
    proc = subprocess.run(["git", "show-ref", "--verify", "--quiet", "refs/heads/" + branch])
    return proc.returncode == 0


# {
#   "責務": {"sync_branch": "同名のリモートブランチを main へ早送りで揃え、ローカルを main に合わせる"},
#   "処理": ["origin を取得する", "リモートの同名ブランチが main の祖先かを確かめる", "ローカルの同名ブランチに main にないコミットがあれば止める", "現在のブランチなら作り直し、別のブランチなら参照だけを main に向ける", "同名のリモートブランチへ早送りで push する"],
#   "引数": {"branch": "PR のブランチ名"},
#   "戻り値": {"synced": "早送りで揃えた場合 True"},
#   "副作用": {"git": "リモートの同名ブランチを早送りで更新し、ローカルのブランチを作り直す（強制 push はしない）"},
#   "エラー": {"RuntimeError": "祖先でない（強制が要る）場合は何もせず例外を出す"}
# }
def sync_branch(branch):
    run(["git", "fetch", "-q", "origin"])
    proc = subprocess.run(
        ["git", "merge-base", "--is-ancestor", "origin/" + branch, "origin/main"],
        capture_output=True,
    )
    if proc.returncode != 0:
        raise RuntimeError("origin/" + branch + " が main の祖先ではありません。強制 push が要るため止めます。")
    local_only = run(["git", "rev-list", branch, "--not", "origin/main"]) if local_branch_exists(branch) else ""
    if local_only.strip():
        raise RuntimeError(branch + " に main にないコミットがあります。作り直さずに止めます。")
    current = run(["git", "rev-parse", "--abbrev-ref", "HEAD"]).strip()
    if current == branch:
        run(["git", "checkout", "-q", "-B", branch, "origin/main"])
    else:
        run(["git", "branch", "-f", branch, "origin/main"])
    run(["git", "push", "-q", "origin", "HEAD:" + branch])
    return True


# {
#   "責務": {"main": "PR の状態を確かめ、CI が成功していれば merge して同期する"},
#   "処理": ["PR を読む", "既にマージ済みなら同期だけ行う", "verify が終わるまで待つ", "失敗・時間切れ・マージ不可なら理由を出して止まる", "成功ならマージして同期する"],
#   "引数": {},
#   "戻り値": {"code": "終了コード"}
# }
def main():
    parser = argparse.ArgumentParser(description="PR を CI 確認・マージ・同期まで行います。")
    parser.add_argument("number", type=int)
    parser.add_argument("--timeout-min", type=int, default=120)
    parser.add_argument("--check-only", action="store_true", help="マージも同期もせず、状態だけ表示する")
    args = parser.parse_args()
    if args.timeout_min < 1:
        print("--timeout-min は 1 以上にしてください", file=sys.stderr)
        return EXIT_ARG

    info = pr_info(args.number)
    if info["merged"]:
        sync_branch(info["branch"])
        print("PR #" + str(args.number) + " はマージ済みです。main に同期しました。")
        return EXIT_OK
    if info["state"] != "open":
        print("PR #" + str(args.number) + " は閉じています。着地できません。", file=sys.stderr)
        return EXIT_FAIL

    result = wait_verify(info["sha"], args.timeout_min)
    # mergeable_state は確認の直後は一時的に unstable になることがあるため、少し待って読み直す
    for _ in range(MERGE_STATE_RETRIES):
        if info["mergeable_state"] != "unstable":
            break
        time.sleep(POLL_SECONDS)
        info = pr_info(args.number)
    summary = " ".join(name + "=" + str(conc or state) for name, (state, conc) in sorted(result["jobs"].items()))
    if result["timed_out"]:
        print("時間切れです（" + summary + "）。CI が終わってから再度実行してください。", file=sys.stderr)
        return EXIT_FAIL
    failed = [name for name, (_, conc) in result["jobs"].items() if conc != "success"]
    if not result["jobs"] or failed:
        print("CI が成功していません（" + summary + "）。マージしません。", file=sys.stderr)
        return EXIT_FAIL
    if args.check_only:
        print("CI 成功（" + summary + "）。mergeable_state=" + str(info["mergeable_state"]))
        return EXIT_OK
    if info["mergeable_state"] != "clean":
        print("マージ可能な状態ではありません（mergeable_state=" + str(info["mergeable_state"]) + "）。", file=sys.stderr)
        return EXIT_FAIL

    run(["gh", "api", "-X", "PUT", "repos/" + REPO + "/pulls/" + str(args.number) + "/merge", "-f", "merge_method=merge"])
    sync_branch(info["branch"])
    print("PR #" + str(args.number) + " をマージし、main に同期しました（" + summary + "）。")
    return EXIT_OK


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        sys.exit(EXIT_FAIL)
