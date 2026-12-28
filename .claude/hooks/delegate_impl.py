"""PreToolUse フック: 実装はサブエージェントに任せる方針を強制する。
  1) 主担当(agent_id なし)がソースコードを Edit / Write / NotebookEdit するのを拒否する
  2) Agent / Task の呼び出しで、使うモデルが決まらないものを拒否する
  3) Agent / Task の起動に、tools/batch.py での並列作業の宣言を必要とする（件数は目安の下限で、超えても拒否しない）
拒否は permissionDecision "deny" の JSON を返す。通す時と例外・不正な入力は、何も出力せず終了コード0。
"""

import json
import os
import re
import sys
import tempfile

EDIT_TOOLS = ("Edit", "Write", "NotebookEdit")
AGENT_TOOLS = ("Agent", "Task")
SOURCE_EXTENSIONS = tuple(
    ".py .gd .js .jsx .ts .tsx .mjs .cjs .cs .cpp .cc .c .h .hpp .rs .go .java .kt .swift .rb .php "
    ".lua .sh .ps1 .psm1 .bat .cmd .html .css .scss .vue .svelte .sql .shader .glsl .gdshader .ipynb".split()
)
# model の指定が必須になる汎用の型(None は subagent_type の省略)
GENERIC_TYPES = (None, "", "general-purpose", "claude")
# モデル別の配分上限(比率)。合計に対する各段階の取り分
TIER_SHARE = {"haiku": 0.95, "sonnet": 0.05, "opus": 0.0}
# 組み込みの実装担当の型と、その型が使う段階
TIER_BY_TYPE = {"implementer": "haiku", "implementer-sonnet": "sonnet", "implementer-opus": "opus"}
# 比率の判定に足す余裕(件数)
SLACK = 1
# 利用件数の台帳(プロジェクト直下の相対パス)
LEDGER_RELATIVE = os.path.join(".claude", "state", "agent-usage.json")
# 端末固有の作業用フォルダは配布版では持たない
SCRATCH_DIR = None

# 並列作業の宣言(バッチ)の状態ファイル（プロジェクト直下の相対パス。tools/batch.py と同じ）
BATCH_RELATIVE = os.path.join(".claude", "state", "batch.json")
BATCH_NONE_REASON = (
    "[delegate_impl] 並列作業の前に tools/batch.py start --size N --reason ... で件数を宣言してください（目安8件）。"
)

EDIT_REASON = (
    "[delegate_impl] 主担当はソースコードを直接編集できません。"
    'Agent ツールで subagent_type="implementer"(haiku、基本)、難しい実装は "implementer-sonnet"、'
    '設計をまたぐ難所は "implementer-opus" に、対象ファイル・変更内容・検証コマンドを渡して書かせてください。'
    "Bash などで回り込んで書かないでください。"
    '呼び出し例: Agent(subagent_type="implementer", description="…", prompt="対象ファイル: … / 変更内容: … / 検証コマンド: …")'
)
AGENT_REASON = (
    "[delegate_impl] サブエージェントのモデルが指定されていません。model を指定して呼び直してください。"
    '基本は "haiku"、高度な作業は "sonnet" か "opus" です。'
    '呼び出し例: Agent(subagent_type="general-purpose", model="haiku", …)'
)


# {
#   "責務": {"normalize": "パスを比較できる形にそろえる"},
#   "処理": ["相対パスを基準フォルダに結合する", "区切り文字と .. を整理する", "実体パスに直し、大文字小文字をそろえる"],
#   "引数": {"path": "対象のパス", "cwd": "相対パスの基準フォルダ"},
#   "戻り値": {"normalized": "正規化した絶対パス"}
# }
def normalize(path, cwd=""):
    joined = path if os.path.isabs(path) else os.path.join(cwd, path)
    return os.path.normcase(os.path.realpath(os.path.normpath(joined)))


# {
#   "責務": {"relative_inside": "パスがフォルダの下にある場合に、そこからの相対部分を返す"},
#   "処理": ["基準フォルダを正規化する", "前方一致を区切り文字込みで判定する"],
#   "引数": {"target": "正規化済みの対象パス", "base": "基準フォルダ"},
#   "戻り値": {"relative": "フォルダの下なら相対パス、違えば None"}
# }
def relative_inside(target, base):
    prefix = normalize(base).rstrip(os.sep) + os.sep
    return target[len(prefix) :] if target.startswith(prefix) else None


# {
#   "責務": {"home_dir": "利用者のホームフォルダを返す"},
#   "処理": ["USERPROFILE を優先し、無ければ ~ を展開する"],
#   "引数": {},
#   "戻り値": {"home": "ホームフォルダのパス"}
# }
def home_dir():
    return os.environ.get("USERPROFILE") or os.path.expanduser("~")


# {
#   "責務": {"is_exempt": "主担当でも編集してよい場所かを判定する"},
#   "処理": ["プロジェクト外の一時フォルダの下なら許可する", "ホームの .claude の下なら許可する", ".claude/worktrees の下は許可しない"],
#   "引数": {"target": "正規化済みの対象パス"},
#   "戻り値": {"exempt": "許可する場所なら True"}
# }
def is_exempt(target):
    scratch = [SCRATCH_DIR, os.environ.get("TEMP"), os.environ.get("TMP")]
    # Linux は TEMP/TMP が無いことが多いため、TMPDIR と標準の一時フォルダも除外する
    scratch += [os.environ.get("TMPDIR"), tempfile.gettempdir()]
    local = os.environ.get("LOCALAPPDATA")
    if local:
        scratch.append(os.path.join(local, "Temp"))
    # プロジェクト自体が一時フォルダの下にある場合は、その中を一時ファイル扱いにしない
    project = os.environ.get("CLAUDE_PROJECT_DIR")
    in_project = bool(project) and relative_inside(target, project) is not None
    if not in_project and any(base and relative_inside(target, base) is not None for base in scratch):
        return True

    relative = relative_inside(target, os.path.join(home_dir(), ".claude"))
    if relative is None:
        return False
    # worktree の中身はプロジェクトのソースなので、設定フォルダ扱いにしない
    parts = relative.split(os.sep)
    in_worktree = parts[0] == "worktrees" or any(pair == (".claude", "worktrees") for pair in zip(parts, parts[1:]))
    return not in_worktree


# {
#   "責務": {"check_edit": "規則1(主担当のソースコード編集)を判定する"},
#   "処理": ["サブエージェントの呼び出しは通す", "対象パスの拡張子を確かめる", "除外する場所でなければ拒否する"],
#   "引数": {"data": "フックの入力全体", "tool_input": "ツールの入力"},
#   "戻り値": {"reason": "拒否する場合は理由、通す場合は None"}
# }
def check_edit(data, tool_input):
    if data.get("agent_id"):
        return None
    path = tool_input.get("file_path") or tool_input.get("notebook_path")
    if not path:
        return None
    target = normalize(path, data.get("cwd") or "")
    # Windows は末尾の空白とピリオドを無視して保存するため、取り除いて判定する
    if not target.rstrip(" .").lower().endswith(SOURCE_EXTENSIONS):
        return None
    return None if is_exempt(target) else EDIT_REASON


# {
#   "責務": {"read_frontmatter": "エージェント定義の frontmatter を読む"},
#   "処理": ["先頭の --- から次の --- までを取り出す", "字下げのない key: value を辞書にする"],
#   "引数": {"path": "定義ファイルのパス"},
#   "戻り値": {"fields": "frontmatter の項目。無ければ空の辞書"}
# }
def read_frontmatter(path):
    with open(path, encoding="utf-8-sig", errors="replace") as handle:
        lines = handle.read().splitlines()
    fields = {}
    if not lines or lines[0].strip() != "---":
        return fields
    for line in lines[1:]:
        if line.strip() == "---":
            break
        match = re.match(r"([A-Za-z][\w-]*)\s*:(.*)$", line)
        if match:
            fields[match.group(1)] = match.group(2).strip().strip("\"'").strip()
    return fields


# {
#   "責務": {"find_definition": "指定した型のエージェント定義を探す"},
#   "処理": ["プロジェクト、利用者の順に agents フォルダを調べる", "frontmatter の name の一致を優先し、次にファイル名の一致を使う"],
#   "引数": {"name": "subagent_type の値", "cwd": "プロジェクトのフォルダ"},
#   "戻り値": {"fields": "見つかった定義の frontmatter。無ければ None"}
# }
def find_definition(name, cwd):
    roots = ([cwd] if cwd else []) + [home_dir()]
    for root in roots:
        folder = os.path.join(root, ".claude", "agents")
        if not os.path.isdir(folder):
            continue
        by_file = None
        for entry in sorted(os.listdir(folder)):
            if not entry.lower().endswith(".md"):
                continue
            fields = read_frontmatter(os.path.join(folder, entry))
            if fields.get("name") == name:
                return fields
            if entry[:-3].lower() == name.lower():
                by_file = fields
        if by_file is not None:
            return by_file
    return None


# {
#   "責務": {"check_agent": "規則2(サブエージェントのモデル指定)を判定する"},
#   "処理": ["model 指定、fork、プラグインの型は通す", "汎用の型は拒否する", "定義ファイルがあって model が無ければ拒否する"],
#   "引数": {"data": "フックの入力全体", "tool_input": "ツールの入力"},
#   "戻り値": {"reason": "拒否する場合は理由、通す場合は None"}
# }
def check_agent(data, tool_input):
    if tool_input.get("model"):
        return None
    name = tool_input.get("subagent_type")
    if name in GENERIC_TYPES:
        return AGENT_REASON
    if name == "fork" or ":" in name:
        return None
    fields = find_definition(name, data.get("cwd") or "")
    # 定義ファイルが無い型は組み込みとみなして通す
    if fields is None or fields.get("model"):
        return None
    return AGENT_REASON


# {
#   "責務": {"normalize_tier": "文字列から段階名(haiku / sonnet / opus)を取り出す"},
#   "処理": ["文字列を小文字にする", "haiku、sonnet、opus の順に部分一致を調べる"],
#   "引数": {"text": "モデル名や定義の文字列"},
#   "戻り値": {"tier": "見つかった段階名。無ければ None"}
# }
def normalize_tier(text):
    # 文字列以外は段階を判定できないため None とする
    if not isinstance(text, str):
        return None
    lowered = text.lower()
    for tier in ("haiku", "sonnet", "opus"):
        if tier in lowered:
            return tier
    return None


# {
#   "責務": {"resolve_tier": "サブエージェント呼び出しが使う段階を決める"},
#   "処理": ["tool_input の model を見る", "subagent_type の組み込み対応を見る", "定義ファイルの model を見る", "どれも無ければ haiku とする"],
#   "引数": {"data": "フックの入力全体", "tool_input": "ツールの入力"},
#   "戻り値": {"tier": "決まった段階名"}
# }
def resolve_tier(data, tool_input):
    tier = normalize_tier(tool_input.get("model"))
    if tier:
        return tier
    name = tool_input.get("subagent_type")
    if isinstance(name, str) and name in TIER_BY_TYPE:
        return TIER_BY_TYPE[name]
    # 定義ファイルの読込みは名前がある場合だけ行う
    if isinstance(name, str) and name:
        fields = find_definition(name, data.get("cwd") or "")
        if fields is not None:
            tier = normalize_tier(fields.get("model"))
            if tier:
                return tier
    return "haiku"


# {
#   "責務": {"project_dir": "プロジェクトのフォルダを返す"},
#   "処理": ["CLAUDE_PROJECT_DIR があればそれを使う", "無ければ入力の cwd を使う"],
#   "引数": {"data": "フックの入力全体"},
#   "戻り値": {"project": "プロジェクトのフォルダ。不明なら空文字"}
# }
def project_dir(data):
    return os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or ""


# {
#   "責務": {"load_ledger": "利用件数の台帳を読む"},
#   "処理": ["ファイルを JSON として読む", "段階ごとの件数を整数にそろえる", "無い・壊れている場合は全て 0 にする"],
#   "引数": {"path": "台帳ファイルのパス"},
#   "戻り値": {"ledger": "{\"counts\": {\"haiku\": int, \"sonnet\": int, \"opus\": int}}"}
# }
def load_ledger(path):
    zero = {"counts": {tier: 0 for tier in TIER_SHARE}}
    try:
        with open(path, encoding="utf-8") as handle:
            raw = json.load(handle)
        counts = raw.get("counts", {})
        return {"counts": {tier: int(counts.get(tier, 0)) for tier in TIER_SHARE}}
    except Exception:
        # 台帳が無い・壊れている場合は未使用として扱う
        return zero


# {
#   "責務": {"save_ledger": "利用件数の台帳を書き換える"},
#   "処理": ["親フォルダを作る", "一時ファイルに書く", "os.replace で差し替える"],
#   "引数": {"path": "台帳ファイルのパス", "ledger": "書く内容"},
#   "戻り値": {},
#   "副作用": {"file": "台帳ファイルを置き換える"}
# }
def save_ledger(path, ledger):
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".agent-usage-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(ledger, handle)
        os.replace(tmp, path)
    except Exception:
        # 失敗した一時ファイルは残さず、例外は呼び出し側へ任せる
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


# {
#   "責務": {"allowed_tiers": "今の件数で追加できる段階の一覧を求める"},
#   "処理": ["件数の合計を求める", "haiku は上限なしで常に使える", "sonnet・opus は 件数+1 が 上限+余裕 以下か調べる"],
#   "引数": {"counts": "段階ごとの件数"},
#   "戻り値": {"allowed": "使える段階名の一覧"}
# }
def allowed_tiers(counts):
    total = sum(counts.values())
    allowed = []
    for tier, share in TIER_SHARE.items():
        # haiku は基本の担当なので、配分の上限を設けない
        if tier == "haiku":
            allowed.append(tier)
            continue
        # 配分が0の段階（opus）は、余裕の件数にも関わらず使わせない
        if share <= 0:
            continue
        if counts[tier] + 1 <= share * (total + 1) + SLACK:
            allowed.append(tier)
    return allowed


# {
#   "責務": {"check_ratio": "規則3(モデル別の配分上限)を判定し、通す場合は件数を記録する"},
#   "処理": ["使う段階を決める", "台帳を読む", "段階が使えなければ理由を作る", "使えれば件数を 1 増やして台帳を保存する"],
#   "引数": {"data": "フックの入力全体", "tool_input": "ツールの入力"},
#   "戻り値": {"reason": "拒否する場合は理由、通す場合は None"},
#   "副作用": {"ledger": "通した場合に台帳の件数を 1 増やす"}
# }
def check_ratio(data, tool_input):
    tier = resolve_tier(data, tool_input)
    path = os.path.join(project_dir(data), LEDGER_RELATIVE)
    ledger = load_ledger(path)
    allowed = allowed_tiers(ledger["counts"])
    if tier not in allowed:
        if allowed:
            return (
                "[delegate_impl] 比率の上限に達したため拒否。今使えるモデル: "
                + ", ".join(allowed)
                + " (指定は model で行う)"
            )
        return "[delegate_impl] 比率の上限のため、しばらく待つか、利用者に配分の変更を相談してください。"
    ledger["counts"][tier] += 1
    save_ledger(path, ledger)
    return None


# {
#   "責務": {"load_batch": "並列作業の宣言(バッチ)の状態を読む"},
#   "処理": ["ファイルを JSON として読む", "declared は 1 以上の整数、launched は 0 以上の整数か確かめる", "無い・壊れている場合は None にする"],
#   "引数": {"path": "状態ファイルのパス"},
#   "戻り値": {"batch": "{declared, launched, reason} の辞書。無い・壊れていれば None"}
# }
def load_batch(path):
    try:
        with open(path, encoding="utf-8") as handle:
            raw = json.load(handle)
        declared = raw["declared"]
        launched = raw["launched"]
        # bool は整数として扱わない
        if isinstance(declared, bool) or isinstance(launched, bool):
            return None
        if not isinstance(declared, int) or not isinstance(launched, int):
            return None
        if declared < 1 or launched < 0:
            return None
        return {"declared": declared, "launched": launched, "reason": str(raw.get("reason", ""))}
    except Exception:
        # 無い・壊れている場合は宣言無しと同じ扱いにする
        return None


# {
#   "責務": {"check_batch": "並列作業の宣言(バッチ)があるかを判定し、通す場合は起動数を記録する"},
#   "処理": ["状態ファイルを読む", "無い・壊れていれば宣言を促す理由を作る", "宣言数を超えても拒否せず、起動数を 1 増やして保存する"],
#   "引数": {"data": "フックの入力全体", "tool_input": "ツールの入力"},
#   "戻り値": {"reason": "拒否する場合は理由、通す場合は None"},
#   "副作用": {"batch": "通した場合に状態ファイルの起動数を 1 増やす"}
# }
def check_batch(data, tool_input):
    path = os.path.join(project_dir(data), BATCH_RELATIVE)
    batch = load_batch(path)
    if batch is None:
        return BATCH_NONE_REASON
    # 宣言数は目安の下限であり、超えた起動も拒否せずに記録する
    batch["launched"] += 1
    # save_ledger は汎用の JSON 書込みとして使う（一時ファイルから差し替える）
    save_ledger(path, batch)
    return None


# {
#   "責務": {"release_batch": "拒否された起動の分だけ、並列作業の起動数を戻す"},
#   "処理": ["状態ファイルを読む", "起動数が 1 以上なら 1 減らして保存する"],
#   "引数": {"data": "フックの入力全体"},
#   "戻り値": {},
#   "副作用": {"batch": "起動数を 1 減らす"}
# }
def release_batch(data):
    path = os.path.join(project_dir(data), BATCH_RELATIVE)
    batch = load_batch(path)
    if batch is None or batch["launched"] <= 0:
        return
    batch["launched"] -= 1
    save_ledger(path, batch)


# {
#   "責務": {"main": "フックの入力を読み、拒否する場合だけ JSON を出力する"},
#   "処理": ["利用者の逃げ道の環境変数を確認する", "利用者側に同じフックがあれば任せる", "stdin を UTF-8 の JSON として読む", "ツールに応じた規則で判定する", "拒否の理由があれば出力する"],
#   "引数": {},
#   "戻り値": [],
#   "副作用": {"stdout": "拒否する場合に permissionDecision の JSON を書く"}
# }
def main():
    if os.environ.get("CLAUDE_ALLOW_DIRECT_IMPL") == "1":
        return
    # 利用者の端末に同じフックがある場合はそちらに任せる（端末固有の除外を保ち、二重に拒否しない）
    user_hook = os.path.join(home_dir(), ".claude", "hooks", "delegate_impl.py")
    if os.path.isfile(user_hook) and not os.path.samefile(user_hook, __file__):
        return
    data = json.loads(sys.stdin.buffer.read().decode("utf-8-sig", "replace"))
    tool = data.get("tool_name")
    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict):
        return

    reason = None
    if tool in EDIT_TOOLS:
        reason = check_edit(data, tool_input)
    elif tool in AGENT_TOOLS:
        reason = check_agent(data, tool_input)
        # モデル指定が通った後に、並列の宣言の件数を判定する
        if reason is None:
            reason = check_batch(data, tool_input)
        # 件数が通った後に、配分の上限を判定する。上限で拒否した場合は件数を戻す
        if reason is None:
            reason = check_ratio(data, tool_input)
            if reason:
                release_batch(data)

    if reason:
        output = {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": reason,
            }
        }
        sys.stdout.write(json.dumps(output, ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # フック自体の不具合で作業を止めない
        pass
