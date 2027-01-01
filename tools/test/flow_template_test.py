"""tools/flow_template.py の単体テスト（unittest・標準ライブラリのみ）。

実行: python3 -m unittest tools/test/flow_template_test.py
"""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr

# リポジトリ直下（tools/test の2つ上）
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
# tools/ を import できるように経路へ加える
sys.path.insert(0, os.path.join(REPO_ROOT, "tools"))

import flow_template  # noqa: E402

# 実在する部品フォルダ（JSON の読み込み検証に使う）
UNIT_DIR = os.path.join(REPO_ROOT, "components", "unit-normalizer")
RDFA_DIR = os.path.join(REPO_ROOT, "components", "rdfa-extractor")
SCRIPT = os.path.join(REPO_ROOT, "tools", "flow_template.py")


# {
#   "責務": {"FlowTemplateTest": "flow_template の関数と CLI の振る舞いを検証する"},
#   "フィールド": {"tmp": "テスト用の一時フォルダ（テストごとに作って消す）"},
#   "処理": ["一時フォルダを作る", "部品フォルダを用意する", "テスト後に一時フォルダを消す"]
# }
class FlowTemplateTest(unittest.TestCase):

    # {
    #   "責務": {"setUp": "テストごとに一時フォルダを作る"},
    #   "処理": ["一時フォルダを作る", "テスト用の部品フォルダ（manifest.json）を書く"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="flow_template_test_")

    # {
    #   "責務": {"tearDown": "テストで作った一時フォルダを消す"},
    #   "処理": ["一時フォルダを再帰的に消す"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    # {
    #   "責務": {"write_manifest": "テスト用の manifest.json を部品フォルダに書く"},
    #   "処理": ["部品フォルダを作る", "内容を JSON として書く"],
    #   "引数": {"folder": "部品フォルダ名", "data": "manifest の内容（dict）"},
    #   "戻り値": {"path": "作った部品フォルダのパス"},
    #   "副作用": {"一時フォルダ": "部品フォルダと manifest.json を作る"}
    # }
    def write_manifest(self, folder, data):
        path = os.path.join(self.tmp, folder)
        os.makedirs(path, exist_ok=True)
        with open(os.path.join(path, "manifest.json"), "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
        return path

    # {
    #   "責務": {"sample_manifest": "入力の型が違う、テスト用の manifest を返す"},
    #   "処理": ["契約1つと操作1つを持つ dict を組み立てる"],
    #   "引数": {},
    #   "戻り値": {"manifest": "テスト用の manifest（dict）"}
    # }
    def sample_manifest(self):
        return {
            "id": "open-scraping.sample-tool",
            "version": "1.2.3",
            "contracts": [
                {
                    "id": "open-scraping.sample-tool/v1",
                    "operations": [
                        {
                            "name": "do_thing",
                            "inputs": {
                                "text": {"type": "open-scraping.cell-value/v1", "required": True, "json_type": "string"},
                                "count": {"type": "open-scraping.count/v1", "required": False, "json_type": "number"},
                                "items": {"type": "open-scraping.list/v1", "required": False, "json_type": "array"},
                                "flag": {"type": "open-scraping.flag/v1", "required": False, "json_type": "boolean"},
                                "other": {"type": "open-scraping.other/v1", "required": False},
                            },
                            "outputs": {"result": {"type": "open-scraping.out/v1", "required": True}},
                        }
                    ],
                }
            ],
        }

    # {
    #   "責務": {"test_sanitize_name": "部品フォルダ名や操作名を段名・別名の形に直すことを検証する"},
    #   "処理": ["ハイフンが _ に変わり、語が連結されないことを確かめる", "大文字が小文字になることを確かめる", "空になる名前は ValueError になることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_sanitize_name(self):
        self.assertEqual(flow_template.sanitize_name("unit-normalizer"), "unit_normalizer")
        self.assertEqual(flow_template.sanitize_name("Rdfa-Extractor2"), "rdfa_extractor2")
        self.assertEqual(flow_template.sanitize_name("normalize_unit"), "normalize_unit")
        with self.assertRaises(ValueError):
            flow_template.sanitize_name("")

    # {
    #   "責務": {"test_build_flow_unit_normalizer": "unit-normalizer の normalize_unit から docs の例と同じ形の雛形ができることを検証する"},
    #   "処理": ["雛形を作る", "トップレベルの並びと値を確かめる", "入力・段・出力の参照を確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_build_flow_unit_normalizer(self):
        flow = flow_template.build_flow(UNIT_DIR, "normalize_unit")
        self.assertEqual(list(flow.keys()), ["schema_version", "kind", "id", "description", "inputs", "components", "nodes", "execution", "outputs"])
        self.assertEqual(flow["schema_version"], "0.3")
        self.assertEqual(flow["kind"], "flow")
        self.assertEqual(flow["id"], "unit-normalizer-normalize-unit-flow")
        # raw と source の2入力が flow.inputs と nodes[0].inputs に並ぶ
        self.assertEqual(set(flow["inputs"].keys()), {"raw", "source"})
        self.assertEqual(flow["inputs"]["raw"]["type"], "open-scraping.cell-value/v1")
        self.assertIsNone(flow["inputs"]["raw"]["value"])
        node = flow["nodes"][0]
        self.assertEqual(node["id"], "normalize_unit")
        self.assertEqual(node["component"], "unit_normalizer")
        self.assertEqual(node["operation"], "normalize_unit")
        self.assertEqual(node["inputs"]["raw"], {"$ref": "flow.inputs.raw"})
        self.assertEqual(node["inputs"]["source"], {"$ref": "flow.inputs.source"})
        # 別名の部品の実装・契約・版を components に書く
        comp = flow["components"]["unit_normalizer"]
        self.assertEqual(comp["implementation"], "open-scraping.unit-normalizer")
        self.assertEqual(comp["contract"], "open-scraping.unit-normalizer/v1")
        self.assertEqual(comp["implementation_version"], "0.1.0")
        self.assertEqual(comp["config"], {})
        self.assertEqual(flow["execution"], {"max_parallel_nodes": 1, "timeout_ms": 10000, "on_node_failure": "stop"})
        self.assertEqual(flow["outputs"], {"result": {"$ref": "nodes.normalize_unit.outputs.result"}})

    # {
    #   "責務": {"test_placeholder_values": "manifest の型に合わせた仮の値になることを検証する"},
    #   "処理": ["json_type ごとの仮の値を確かめる", "json_type が無い時は null になることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_placeholder_values(self):
        manifest = self.sample_manifest()
        inputs = manifest["contracts"][0]["operations"][0]["inputs"]
        path = self.write_manifest("sample-tool", manifest)
        flow = flow_template.build_flow(path, "do_thing")
        values = {name: spec["value"] for name, spec in flow["inputs"].items()}
        self.assertEqual(values, {"text": "", "count": 0, "items": [], "flag": False, "other": None})
        self.assertEqual(set(inputs.keys()), set(values.keys()))

    # {
    #   "責務": {"test_build_flow_operation_output_names": "操作ごとの出力名（extract_rdfa の items と truncated）が参照に使われることを検証する"},
    #   "処理": ["rdfa-extractor の extract_rdfa から雛形を作る", "outputs が items と truncated の参照になることを確かめる", "result が無いことを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_build_flow_operation_output_names(self):
        flow = flow_template.build_flow(RDFA_DIR, "extract_rdfa")
        self.assertEqual(
            flow["outputs"],
            {
                "items": {"$ref": "nodes.extract_rdfa.outputs.items"},
                "truncated": {"$ref": "nodes.extract_rdfa.outputs.truncated"},
            },
        )
        self.assertNotIn("result", flow["outputs"])

    # {
    #   "責務": {"test_build_flow_missing_operation": "操作名が無い時に ValueError になることを検証する"},
    #   "処理": ["存在しない操作名で雛形を作る", "ValueError になることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_build_flow_missing_operation(self):
        with self.assertRaises(ValueError):
            flow_template.build_flow(UNIT_DIR, "no_such_operation")

    # {
    #   "責務": {"test_build_flow_broken_manifest": "manifest が無い・壊れている時に ValueError になることを検証する"},
    #   "処理": ["manifest が無いフォルダで作る", "JSON として壊れた manifest で作る", "どちらも ValueError になることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_build_flow_broken_manifest(self):
        empty_dir = os.path.join(self.tmp, "no-manifest")
        os.makedirs(empty_dir)
        with self.assertRaises(ValueError):
            flow_template.build_flow(empty_dir, "normalize_unit")
        broken = os.path.join(self.tmp, "broken")
        os.makedirs(broken)
        with open(os.path.join(broken, "manifest.json"), "w", encoding="utf-8") as fh:
            fh.write("{ 壊れた JSON")
        with self.assertRaises(ValueError):
            flow_template.build_flow(broken, "normalize_unit")

    # {
    #   "責務": {"test_main_success_and_json_load": "CLI が2つの実在部品から JSON を作り、json.load できることを検証する"},
    #   "処理": ["unit-normalizer の雛形を一時フォルダへ出す", "rdfa-extractor の雛形も出す", "両方を json.load して読めることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_main_success_and_json_load(self):
        for component_dir, operation in ((UNIT_DIR, "normalize_unit"), (RDFA_DIR, "extract_rdfa")):
            out = os.path.join(self.tmp, os.path.basename(component_dir) + ".json")
            self.assertEqual(flow_template.main([component_dir, operation, out]), 0)
            with open(out, encoding="utf-8") as fh:
                data = json.load(fh)
            self.assertEqual(data["kind"], "flow")
            self.assertEqual(data["nodes"][0]["operation"], operation)

    # {
    #   "責務": {"test_main_unknown_operation_exit_2": "操作名が無い時に終了コード2で標準エラーへ理由を出すことを検証する"},
    #   "処理": ["存在しない操作名で main を呼ぶ", "終了コード2を確かめる", "標準エラーに理由が出ることを確かめる", "出力先が作られないことを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_main_unknown_operation_exit_2(self):
        out = os.path.join(self.tmp, "x.json")
        err = io.StringIO()
        with redirect_stderr(err):
            code = flow_template.main([UNIT_DIR, "no_such_operation", out])
        self.assertEqual(code, 2)
        self.assertIn("操作名", err.getvalue())
        self.assertFalse(os.path.exists(out))

    # {
    #   "責務": {"test_main_existing_output_needs_force": "既存の出力先を上書きせず、--force の時だけ上書きすることを検証する"},
    #   "処理": ["既存ファイルを作る", "--force 無しで main を呼び、終了コード2と内容の不変を確かめる", "--force 付きで上書きされることを確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_main_existing_output_needs_force(self):
        out = os.path.join(self.tmp, "exists.json")
        with open(out, "w", encoding="utf-8") as fh:
            fh.write("原本")
        err = io.StringIO()
        with redirect_stderr(err):
            code = flow_template.main([UNIT_DIR, "normalize_unit", out])
        self.assertEqual(code, 2)
        with open(out, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), "原本")
        self.assertEqual(flow_template.main([UNIT_DIR, "normalize_unit", out, "--force"]), 0)
        with open(out, encoding="utf-8") as fh:
            self.assertEqual(json.load(fh)["kind"], "flow")

    # {
    #   "責務": {"test_script_exit_code": "スクリプトを直接実行した時の終了コードを検証する"},
    #   "処理": ["操作名が無い引数でスクリプトを起動する", "終了コード2を確かめる"],
    #   "引数": {},
    #   "戻り値": {}
    # }
    def test_script_exit_code(self):
        out = os.path.join(self.tmp, "script.json")
        result = subprocess.run(
            [sys.executable, "-I", SCRIPT, UNIT_DIR, "no_such_operation", out],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 2)
        self.assertTrue(result.stderr.strip())


if __name__ == "__main__":
    unittest.main()
