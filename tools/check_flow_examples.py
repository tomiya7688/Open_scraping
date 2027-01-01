"""docs/examples のフロー定義（flow JSON）をオフラインで検査する道具（標準ライブラリのみ）。

使い方:
  python3 tools/check_flow_examples.py [ファイル ...]
    例: python3 tools/check_flow_examples.py docs/examples/unit-normalize-flow.json
    引数なしでは docs/examples/*.json を全件検査する

処理の概要:
  - JSON として読めるか確認する
  - 必須キー（schema_version, kind="flow", id, inputs, components, nodes, outputs）を確認する
  - nodes の id の重複、各 node の component が components のキーにあるかを確認する
  - nodes の inputs と outputs にある $ref の形と参照先（flow.inputs の名前、または段の id）を確認する
  - npm test や runFlow は使わない

終了コード: 0=全件成功 / 1=失敗が1件以上ある
"""

import glob
import json
import os
import re
import sys

# リポジトリ直下（tools の1つ上）
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
# 既定で検査するフロー定義の置き場所
EXAMPLES_DIR = os.path.join(REPO_ROOT, "docs", "examples")
# フロー定義の必須キー
REQUIRED_KEYS = ("schema_version", "kind", "id", "inputs", "components", "nodes", "outputs")
# フロー定義の kind の正しい値
FLOW_KIND = "flow"
# flow.inputs の参照形式（名前は英字または _ で始まる英数字・_）
FLOW_INPUT_REF = re.compile(r"^flow\.inputs\.([A-Za-z_][A-Za-z0-9_]*)$")
# 段の出力の参照形式（段 id は英数字・_・-、出力名は英数字・_）
NODE_OUTPUT_REF = re.compile(r"^nodes\.([A-Za-z0-9_-]+)\.outputs\.([A-Za-z0-9_]+)$")
# 終了コード
EXIT_OK = 0
EXIT_FAILED = 1


# {
#   "責務": {"load_json": "ファイルを JSON として読み、失敗理由を返す"},
#   "処理": ["UTF-8 で開いて json.load する", "読めない・JSON として壊れている場合は理由を返す"],
#   "引数": {"path": "読み込むファイルのパス"},
#   "戻り値": {"data": "読み込んだ値（失敗時は None）", "error": "失敗理由（成功時は None）"},
#   "エラー": {"OSError": "読み込めない場合は理由文字列にして返す", "ValueError": "JSON として壊れている場合は理由文字列にして返す"}
# }
def load_json(path):
    # ファイルを開いて JSON として読む
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh), None
    except OSError as exc:
        return None, "ファイルを読めません: " + str(exc)
    except ValueError as exc:
        return None, "JSON として読めません: " + str(exc)


# {
#   "責務": {"check_required_keys": "フロー定義の必須キーと kind の値を確認する"},
#   "処理": ["トップレベルが辞書か確認する", "必須キーが全てあるか確認する", "kind が flow か確認する"],
#   "引数": {"flow": "読み込んだフロー定義（値）"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト（問題が無ければ空）"},
#   "エラー": {}
# }
def check_required_keys(flow):
    # トップレベルが辞書でなければ以降の検査ができないので失敗にする
    if not isinstance(flow, dict):
        return ["トップレベルが JSON オブジェクトではありません"]
    errors = []
    # 欠けている必須キーを1件ずつ報告する
    for key in REQUIRED_KEYS:
        if key not in flow:
            errors.append("必須キーがありません: " + key)
    # kind は flow でなければならない
    if "kind" in flow and flow["kind"] != FLOW_KIND:
        errors.append("kind が flow ではありません: " + repr(flow["kind"]))
    return errors


# {
#   "責務": {"check_node_list": "nodes の形、id の重複、component の参照先を確認する"},
#   "処理": ["nodes が配列か確認する", "各 node が id と component の文字列を持つか確認する", "id の重複を検出する", "component が components のキーにあるか確認する"],
#   "引数": {"flow": "フロー定義の辞書（components と nodes を含む想定）"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト", "node_ids": "検査に通った段 id の集合"},
#   "エラー": {}
# }
def check_node_list(flow):
    errors = []
    node_ids = set()
    nodes = flow.get("nodes")
    components = flow.get("components")
    # nodes が配列でなければ段の検査はできない
    if not isinstance(nodes, list):
        errors.append("nodes が配列ではありません")
        return errors, node_ids
    # components が辞書でなければ component の照合ができない
    if not isinstance(components, dict):
        errors.append("components がオブジェクトではありません")
        components = {}
    # 段ごとに id の形、重複、component の照合を行う
    for index, node in enumerate(nodes):
        if not isinstance(node, dict):
            errors.append("nodes[%d] がオブジェクトではありません" % index)
            continue
        node_id = node.get("id")
        component = node.get("component")
        if not isinstance(node_id, str) or not node_id:
            errors.append("nodes[%d] の id が文字列ではありません" % index)
            continue
        # 同じ id が2回出たら、参照先が曖昧になるので失敗にする
        if node_id in node_ids:
            errors.append("段の id が重複しています: " + node_id)
        node_ids.add(node_id)
        # component が無い、または components に無い場合は失敗にする
        if not isinstance(component, str):
            errors.append("段 " + node_id + " の component が文字列ではありません")
        elif component not in components:
            errors.append("段 " + node_id + " の component が components にありません: " + component)
    return errors, node_ids


# {
#   "責務": {"check_ref_value": "1つの $ref の値の形と参照先の存在を確認する"},
#   "処理": ["値が文字列か確認する", "flow.inputs.<名前> の形なら名前が flow.inputs にあるか確認する", "nodes.<段id>.outputs.<名前> の形なら段 id が存在するか確認する", "どちらでもなければ不正な形として失敗にする"],
#   "引数": {"ref": "$ref の値（文字列のはず）", "flow_input_names": "flow.inputs のキーの集合", "node_ids": "段 id の集合", "where": "エラー表示用の場所の説明"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト（問題が無ければ空）"},
#   "エラー": {}
# }
def check_ref_value(ref, flow_input_names, node_ids, where):
    # 文字列でない $ref は形が不正なので失敗にする
    if not isinstance(ref, str):
        return [where + ": $ref が文字列ではありません: " + repr(ref)]
    # flow.inputs.<名前> の形の場合は、その入力が存在するか確認する
    match = FLOW_INPUT_REF.match(ref)
    if match:
        if match.group(1) not in flow_input_names:
            return [where + ": 参照先の flow.inputs がありません: " + ref]
        return []
    # nodes.<段id>.outputs.<名前> の形の場合は、参照先の段 id が存在するか確認する
    match = NODE_OUTPUT_REF.match(ref)
    if match:
        if match.group(1) not in node_ids:
            return [where + ": 参照先の段 id がありません: " + ref]
        return []
    # 上の2つ以外の形は不正として失敗にする
    return [where + ": $ref の形が不正です: " + ref]


# {
#   "責務": {"collect_refs": "値の中の全ての $ref を場所つきで集める"},
#   "処理": ["辞書と配列を再帰的にたどる", "キー \"$ref\" の値を場所の説明と一緒に集める"],
#   "引数": {"value": "調べる値", "where": "現在の場所の説明"},
#   "戻り値": {"refs": "(場所の説明, $ref の値) の組のリスト"},
#   "エラー": {}
# }
def collect_refs(value, where):
    refs = []
    # 辞書なら $ref のキーを探し、各子要素を再帰的に調べる
    if isinstance(value, dict):
        for key, child in value.items():
            child_where = where + "." + str(key)
            if key == "$ref":
                refs.append((where, child))
            else:
                refs.extend(collect_refs(child, child_where))
    # 配列なら各要素を再帰的に調べる
    elif isinstance(value, list):
        for index, child in enumerate(value):
            refs.extend(collect_refs(child, "%s[%d]" % (where, index)))
    return refs


# {
#   "責務": {"check_refs": "nodes と outputs にある全ての $ref を検査する"},
#   "処理": ["nodes の各段と outputs の中の $ref を集める", "集めた $ref を check_ref_value で1件ずつ検査する"],
#   "引数": {"flow": "フロー定義の辞書", "node_ids": "段 id の集合"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト"},
#   "エラー": {}
# }
def check_refs(flow, node_ids):
    errors = []
    # flow.inputs のキーを参照先の候補にする（辞書でなければ空）
    inputs = flow.get("inputs")
    flow_input_names = set(inputs.keys()) if isinstance(inputs, dict) else set()
    # nodes と outputs の中の $ref を場所つきで集めて検査する
    refs = collect_refs(flow.get("nodes"), "nodes")
    refs.extend(collect_refs(flow.get("outputs"), "outputs"))
    for where, ref in refs:
        errors.extend(check_ref_value(ref, flow_input_names, node_ids, where))
    return errors


# {
#   "責務": {"check_flow": "読み込み済みのフロー定義を全項目について検査する"},
#   "処理": ["必須キーと kind を確認する", "段の形・id の重複・component の照合を確認する", "$ref の形と参照先を確認する"],
#   "引数": {"flow": "読み込んだフロー定義（値）"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト（問題が無ければ空）"},
#   "エラー": {}
# }
def check_flow(flow):
    errors = check_required_keys(flow)
    # トップレベルが辞書でない場合は、以降の検査ができないのでここで返す
    if not isinstance(flow, dict):
        return errors
    node_errors, node_ids = check_node_list(flow)
    errors.extend(node_errors)
    errors.extend(check_refs(flow, node_ids))
    return errors


# {
#   "責務": {"check_file": "1つのファイルを読み込んで検査し、失敗理由を返す"},
#   "処理": ["load_json で読む", "読めなければその理由を返す", "読めたら check_flow で検査する"],
#   "引数": {"path": "検査するフロー定義ファイルのパス"},
#   "戻り値": {"errors": "失敗理由の文字列のリスト（問題が無ければ空）"},
#   "エラー": {}
# }
def check_file(path):
    flow, error = load_json(path)
    if error is not None:
        return [error]
    return check_flow(flow)


# {
#   "責務": {"default_paths": "引数が無い時に検査する既定のファイル一覧を返す"},
#   "処理": ["docs/examples の直下の *.json を名前順に並べる"],
#   "引数": {},
#   "戻り値": {"paths": "検査するファイルパスのリスト"},
#   "エラー": {}
# }
def default_paths():
    return sorted(glob.glob(os.path.join(EXAMPLES_DIR, "*.json")))


# {
#   "責務": {"main": "引数のファイルを検査し、失敗を1件ずつ表示して終了コードを返す"},
#   "処理": ["引数が無ければ既定のファイル一覧を使う", "各ファイルを check_file で検査する", "失敗は「ファイル名: 理由」の形で1件ずつ表示する", "失敗が1件でもあれば 1、無ければ 0 を返す"],
#   "引数": {"argv": "コマンドライン引数のリスト（None なら sys.argv[1:]）"},
#   "戻り値": {"code": "終了コード（0=全件成功 / 1=失敗あり）"},
#   "エラー": {}
# }
def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    paths = list(args) if args else default_paths()
    failed = 0
    # 各ファイルを検査し、失敗を1件ずつ表示する
    for path in paths:
        name = os.path.relpath(path, REPO_ROOT) if os.path.isabs(path) else path
        for reason in check_file(path):
            failed += 1
            print("NG: " + name + ": " + reason)
    if failed:
        print("失敗 %d 件（検査ファイル %d 件）" % (failed, len(paths)))
        return EXIT_FAILED
    print("OK: 検査ファイル %d 件すべて成功" % len(paths))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
