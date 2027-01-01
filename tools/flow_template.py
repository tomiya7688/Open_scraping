"""部品の manifest.json からフロー例の雛形（flow JSON）を作る補助コマンド（標準ライブラリのみ）。

使い方:
  python3 tools/flow_template.py <部品フォルダ> <操作名> <出力パス> [--force]
    例: python3 tools/flow_template.py components/unit-normalizer normalize_unit /tmp/x.json

処理の概要:
  - 部品フォルダの manifest.json の contracts[0].operations から操作名が一致するものを探す
  - 操作の inputs の名前ごとに flow.inputs のキーと nodes[0].inputs の $ref を作る
  - 段名（node id）は操作名から、部品の別名（components のキー）は部品フォルダ名から作る
  - 出力は docs/examples/unit-normalize-flow.json と同じ形（schema_version 0.3）

終了コード: 0=成功 / 2=引数・manifest・操作名の不正、または出力先が既に有り --force が無い
"""

import argparse
import json
import os
import re
import sys

# flow JSON の schema_version（docs/examples/unit-normalize-flow.json に合わせる）
SCHEMA_VERSION = "0.3"
# 入力や状態の不正を表す終了コード
EXIT_ERROR = 2
# 部品の manifest のファイル名
MANIFEST_NAME = "manifest.json"
# 段名・別名に使える文字以外を置き換える正規表現（英小文字・数字・_ のみ許す）
NAME_INVALID_CHARS = re.compile(r"[^a-z0-9_]")
# 実行設定の既定値（docs/examples/unit-normalize-flow.json と同じ）
DEFAULT_EXECUTION = {
    "max_parallel_nodes": 1,
    "timeout_ms": 10000,
    "on_node_failure": "stop",
}
# 型に合わせた仮の値の対応（manifest の json_type の値 → 仮の値）
PLACEHOLDER_BY_JSON_TYPE = {
    "string": "",
    "number": 0,
    "integer": 0,
    "array": [],
    "boolean": False,
}


# {
#   "責務": {"sanitize_name": "フォルダ名や操作名を段名・別名に使える形（英小文字・数字・_）へ直す"},
#   "処理": ["英字を小文字にする", "英小文字・数字・_ 以外の文字（ハイフンを含む）を _ に置き換える"],
#   "引数": {"name": "元の名前（部品フォルダ名や操作名）"},
#   "戻り値": {"safe_name": "変換後の名前"},
#   "エラー": {"ValueError": "変換後が空になる場合"}
# }
def sanitize_name(name):
    # 大文字を小文字にそろえる
    lowered = name.lower()
    # ハイフン等を _ に置き換えて単語の区切りを残す（削除すると語が連結されるため）
    safe = NAME_INVALID_CHARS.sub("_", lowered)
    if not safe:
        raise ValueError("名前が空になりました: " + repr(name))
    return safe


# {
#   "責務": {"load_manifest": "部品フォルダの manifest.json を読み、JSON として返す"},
#   "処理": ["<部品フォルダ>/manifest.json を開く", "UTF-8 の JSON として読む", "オブジェクトであることを確かめる"],
#   "引数": {"component_dir": "部品フォルダのパス"},
#   "戻り値": {"manifest": "manifest.json の内容（dict）"},
#   "エラー": {"ValueError": "ファイルが無い・JSON として読めない・オブジェクトでない場合"}
# }
def load_manifest(component_dir):
    path = os.path.join(component_dir, MANIFEST_NAME)
    # 読めない原因（無い・権限・文字コード）は利用者に分かる文言で包み直す
    try:
        with open(path, encoding="utf-8") as fh:
            manifest = json.load(fh)
    except (OSError, UnicodeDecodeError) as exc:
        raise ValueError("manifest.json を読めません: " + path + " (" + str(exc) + ")")
    except json.JSONDecodeError as exc:
        raise ValueError("manifest.json の JSON が不正です: " + path + " (" + str(exc) + ")")
    if not isinstance(manifest, dict):
        raise ValueError("manifest.json の最上位がオブジェクトではありません: " + path)
    return manifest


# {
#   "責務": {"find_operation": "manifest の contracts[0].operations から操作名が一致する操作を探す"},
#   "処理": ["contracts[0] の存在と形を確かめる", "operations を順に見て name が一致するものを返す"],
#   "引数": {"manifest": "部品の manifest（dict）", "operation_name": "探す操作名"},
#   "戻り値": {"contract": "操作を含む契約（dict）", "operation": "一致した操作（dict）"},
#   "エラー": {"ValueError": "契約が無い、または操作名が無い場合"}
# }
def find_operation(manifest, operation_name):
    contracts = manifest.get("contracts")
    # 仕様では contracts[0] を見る。空や不正な形なら理由を返す
    if not isinstance(contracts, list) or not contracts or not isinstance(contracts[0], dict):
        raise ValueError("manifest に contracts[0] がありません")
    contract = contracts[0]
    operations = contract.get("operations")
    if not isinstance(operations, list):
        raise ValueError("contracts[0].operations が配列ではありません")
    for operation in operations:
        if isinstance(operation, dict) and operation.get("name") == operation_name:
            return contract, operation
    raise ValueError("操作名が manifest にありません: " + operation_name)


# {
#   "責務": {"placeholder_value": "入力の型に合わせた仮の値を返す"},
#   "処理": ["入力定義の json_type を見る", "PLACEHOLDER_BY_JSON_TYPE に対応する値を返す", "対応が無ければ null を返す"],
#   "引数": {"input_def": "manifest の入力定義（dict）"},
#   "戻り値": {"value": "仮の値（文字列は空、数値は0、配列は空、真偽値は false、それ以外は null）"},
#   "補足": ["現在の manifest には json_type が無いため、既定では null になる"]
# }
def placeholder_value(input_def):
    # 型名として json_type を使う（manifest に無い場合は null）
    json_type = input_def.get("json_type") if isinstance(input_def, dict) else None
    if isinstance(json_type, str) and json_type in PLACEHOLDER_BY_JSON_TYPE:
        # 配列などの可変の値は毎回新しいオブジェクトにする
        value = PLACEHOLDER_BY_JSON_TYPE[json_type]
        return list(value) if isinstance(value, list) else value
    return None


# {
#   "責務": {"output_names": "操作の outputs 定義から出力名の一覧を返す"},
#   "処理": ["操作の outputs が空でないオブジェクトならそのキーを順に集める", "定義が無い・形が不正な時は既定の result を返す"],
#   "引数": {"operation": "manifest の操作定義（dict）"},
#   "戻り値": {"names": "出力名の一覧（list of str）"},
#   "補足": ["rdfa-extractor の extract_rdfa は items と truncated を返す", "定義が読めない時だけ result を使う"]
# }
def output_names(operation):
    outputs = operation.get("outputs") if isinstance(operation, dict) else None
    # 出力定義が空でないオブジェクトの時だけ、そのキーを出力名として使う
    if isinstance(outputs, dict) and outputs:
        return [str(name) for name in outputs.keys()]
    return ["result"]


# {
#   "責務": {"build_flow": "部品の操作から flow JSON の雛形（dict）を組み立てる"},
#   "処理": ["部品フォルダ名から別名を作る", "操作名から段名を作る", "入力ごとに flow.inputs と nodes[0].inputs を作る", "実行設定と出力を組み立てる"],
#   "引数": {"component_dir": "部品フォルダのパス", "operation_name": "操作名"},
#   "戻り値": {"flow": "docs/examples/unit-normalize-flow.json と同じ形の dict"},
#   "エラー": {"ValueError": "manifest が読めない・操作名が無い・名前を作れない場合"},
#   "補足": [
#     "段名（nodes の id と出力の参照）は操作名から作る",
#     "部品の別名（components のキー）は部品フォルダ名から作る",
#     "flow の id は「部品フォルダ名-操作名-flow」（操作名の _ は - に置き換える）"
#   ]
# }
def build_flow(component_dir, operation_name):
    manifest = load_manifest(component_dir)
    contract, operation = find_operation(manifest, operation_name)

    # 部品フォルダ名から別名と id の元を作る
    folder_name = os.path.basename(os.path.normpath(component_dir))
    alias = sanitize_name(folder_name)
    # 段名は操作名から作る
    node_id = sanitize_name(operation_name)

    # 入力ごとに flow.inputs と nodes[0].inputs の参照を作る
    flow_inputs = {}
    node_inputs = {}
    operation_inputs = operation.get("inputs") or {}
    for input_name, input_def in operation_inputs.items():
        input_type = input_def.get("type", "") if isinstance(input_def, dict) else ""
        flow_inputs[input_name] = {
            "type": input_type,
            "value": placeholder_value(input_def),
        }
        node_inputs[input_name] = {"$ref": "flow.inputs." + input_name}

    # 出力は操作の outputs の名前ごとに、段の出力を参照する（定義が無い時は result）
    outputs = {}
    for output_name in output_names(operation):
        outputs[output_name] = {"$ref": "nodes." + node_id + ".outputs." + output_name}

    # 部品の実装 id と契約 id、版を components に書く（実行時に照合される）
    components = {
        alias: {
            "implementation": manifest.get("id", ""),
            "contract": contract.get("id", ""),
            "config": {},
            "implementation_version": manifest.get("version", ""),
        }
    }

    flow_id = folder_name + "-" + operation_name.replace("_", "-") + "-flow"
    return {
        "schema_version": SCHEMA_VERSION,
        "kind": "flow",
        "id": flow_id,
        "description": "部品 " + folder_name + " の操作 " + operation_name + " を1段で実行する雛形です。入力の値は仮の値です。",
        "inputs": flow_inputs,
        "components": components,
        "nodes": [
            {
                "id": node_id,
                "component": alias,
                "operation": operation_name,
                "inputs": node_inputs,
            }
        ],
        "execution": dict(DEFAULT_EXECUTION),
        "outputs": outputs,
    }


# {
#   "責務": {"write_flow": "flow の雛形を指定の出力パスへ JSON として書き込む"},
#   "処理": ["出力先が既に有るかを確かめる", "無い・--force の時だけ親フォルダを作って書く", "UTF-8 で整形して書く"],
#   "引数": {"flow": "書き込む flow（dict）", "output_path": "出力先のパス", "force": "既存ファイルを上書きするか"},
#   "戻り値": {"written": "書き込んだ場合 True、既存ファイルのため書かなかった場合 False"},
#   "副作用": {"出力先ファイル": "flow の JSON を書き込む（既存の場合は force の時だけ上書き）"},
#   "エラー": {"FileExistsError": "出力先が既に有り force が無い場合"}
# }
def write_flow(flow, output_path, force):
    # 既存ファイルは上書きしない（--force の指定がある時だけ上書きする）
    if os.path.exists(output_path) and not force:
        raise FileExistsError("出力先が既にあります（--force で上書き）: " + output_path)
    parent = os.path.dirname(os.path.abspath(output_path))
    os.makedirs(parent, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as fh:
        # 日本語をそのまま残し、見やすいように 2 桁で整形する
        json.dump(flow, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    return True


# {
#   "責務": {"parse_args": "コマンドライン引数を読む"},
#   "処理": ["部品フォルダ・操作名・出力パスの位置引数を受け取る", "--force の有無を受け取る"],
#   "引数": {"argv": "引数のリスト（None の時は sys.argv を使う）"},
#   "戻り値": {"args": "読み取った引数（argparse の Namespace）"}
# }
def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="部品の manifest から flow 例の雛形を作ります。")
    parser.add_argument("component_dir", help="部品フォルダ（例: components/unit-normalizer）")
    parser.add_argument("operation", help="操作名（例: normalize_unit）")
    parser.add_argument("output_path", help="出力先の JSON ファイル")
    parser.add_argument("--force", action="store_true", help="出力先が既に有っても上書きする")
    return parser.parse_args(argv)


# {
#   "責務": {"main": "引数を読み、雛形を作って書き込み、終了コードを返す"},
#   "処理": ["引数を読む", "flow を組み立てる", "書き込む", "失敗は理由を標準エラーに出して 2 を返す"],
#   "引数": {"argv": "引数のリスト（None の時は sys.argv を使う）"},
#   "戻り値": {"exit_code": "0=成功 / 2=失敗"},
#   "副作用": {"標準エラー": "失敗の理由を書く", "出力先ファイル": "雛形の JSON を書き込む"}
# }
def main(argv=None):
    args = parse_args(argv)
    try:
        flow = build_flow(args.component_dir, args.operation)
        write_flow(flow, args.output_path, args.force)
    except (ValueError, FileExistsError) as exc:
        print("エラー: " + str(exc), file=sys.stderr)
        return EXIT_ERROR
    except OSError as exc:
        print("エラー: 出力できません: " + str(exc), file=sys.stderr)
        return EXIT_ERROR
    return 0


if __name__ == "__main__":
    sys.exit(main())
