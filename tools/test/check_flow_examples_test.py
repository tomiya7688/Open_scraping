"""tools/check_flow_examples.py の単体テスト（unittest・標準ライブラリのみ）。

実行: python3 -m unittest tools/test/check_flow_examples_test.py
"""

import copy
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

# リポジトリ直下（tools/test の2つ上）
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
# tools/ を import できるように経路へ加える
sys.path.insert(0, os.path.join(REPO_ROOT, "tools"))

import check_flow_examples  # noqa: E402


# 正常なフロー定義の雛形（docs/examples/unit-normalize-flow.json と同じ形）
VALID_FLOW = {
    "schema_version": "0.3",
    "kind": "flow",
    "id": "sample-flow",
    "inputs": {
        "value": {"type": "open-scraping.text/v1", "value": "abc"},
    },
    "components": {
        "unit": {
            "implementation": "open-scraping.unit-normalizer",
            "contract": "open-scraping.unit-normalizer/v1",
            "config": {},
            "implementation_version": "0.1.0",
        },
    },
    "nodes": [
        {
            "id": "normalize",
            "component": "unit",
            "operation": "normalize",
            "inputs": {"value": {"$ref": "flow.inputs.value"}},
        },
        {
            "id": "second",
            "component": "unit",
            "operation": "normalize",
            "inputs": {"value": {"$ref": "nodes.normalize.outputs.result"}},
        },
    ],
    "outputs": {
        "result": {"$ref": "nodes.second.outputs.result"},
    },
}


# {
#   "責務": {"CheckFlowExamplesTest": "tools/check_flow_examples.py の検査関数と、ファイル・CLI 単位の振る舞いを検証する"},
#   "処理": ["正常例と各失敗例を辞書から作って検査結果を比べる", "一時フォルダにファイルを書いて main の終了コードと表示を確認する"],
#   "引数": {},
#   "戻り値": {},
#   "エラー": {}
# }
class CheckFlowExamplesTest(unittest.TestCase):
    # 各テストの前に一時フォルダを作る
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    # 各テストの後に一時フォルダを消す
    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    # {
    #   "責務": {"_flow": "正常例を複製し、変更を加えて返す"},
    #   "処理": ["VALID_FLOW を深くコピーする", "与えられた関数でコピーを書き換える"],
    #   "引数": {"mutate": "辞書を受け取って書き換える関数"},
    #   "戻り値": {"flow": "書き換え後のフロー定義"},
    #   "エラー": {}
    # }
    def _flow(self, mutate):
        flow = copy.deepcopy(VALID_FLOW)
        mutate(flow)
        return flow

    # {
    #   "責務": {"_write": "フロー定義を一時フォルダに JSON として書き、そのパスを返す"},
    #   "処理": ["ファイル名を決める", "UTF-8 の JSON として書く"],
    #   "引数": {"name": "ファイル名", "content": "書く内容（辞書または文字列）"},
    #   "戻り値": {"path": "書いたファイルのパス"},
    #   "エラー": {}
    # }
    def _write(self, name, content):
        path = os.path.join(self.tmp, name)
        with open(path, "w", encoding="utf-8") as fh:
            if isinstance(content, str):
                fh.write(content)
            else:
                json.dump(content, fh, ensure_ascii=False)
        return path

    # 正常な例は失敗を返さないこと
    def test_valid_flow_has_no_errors(self):
        self.assertEqual(check_flow_examples.check_flow(VALID_FLOW), [])

    # 必須キーが欠けたら、その名前を理由に含めて失敗すること
    def test_missing_required_key_is_reported(self):
        for key in check_flow_examples.REQUIRED_KEYS:
            flow = self._flow(lambda f, k=key: f.pop(k))
            errors = check_flow_examples.check_flow(flow)
            self.assertTrue(any(key in e for e in errors), (key, errors))

    # kind が flow でなければ失敗すること
    def test_wrong_kind_is_reported(self):
        flow = self._flow(lambda f: f.update({"kind": "step"}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("kind" in e for e in errors), errors)

    # トップレベルが辞書でなければ失敗すること
    def test_non_object_top_level_is_reported(self):
        errors = check_flow_examples.check_flow([1, 2])
        self.assertEqual(len(errors), 1)

    # 段 id が重複していたら失敗すること
    def test_duplicate_node_id_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][1].update({"id": "normalize"}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("重複" in e and "normalize" in e for e in errors), errors)

    # components に無い component を使ったら失敗すること
    def test_unknown_component_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][0].update({"component": "missing"}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("missing" in e for e in errors), errors)

    # component が文字列でなければ失敗すること
    def test_non_string_component_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][0].update({"component": None}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("component" in e for e in errors), errors)

    # 形の不正な $ref は失敗すること（前置きの typo・余分な階層・未知の接頭辞）
    def test_malformed_refs_are_reported(self):
        bad_refs = [
            "flow.input.value",
            "flow.inputs.value.extra",
            "nodes.normalize.output.result",
            "nodes.normalize.outputs",
            "inputs.value",
            "value",
            "",
        ]
        for bad in bad_refs:
            flow = self._flow(lambda f, b=bad: f["nodes"][0]["inputs"].update({"value": {"$ref": b}}))
            errors = check_flow_examples.check_flow(flow)
            self.assertTrue(any("形が不正" in e for e in errors), (bad, errors))

    # $ref の値が文字列でなければ失敗すること
    def test_non_string_ref_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][0]["inputs"].update({"value": {"$ref": 3}}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("文字列ではありません" in e for e in errors), errors)

    # 存在しない flow.inputs を参照したら失敗すること
    def test_missing_flow_input_ref_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][0]["inputs"].update({"value": {"$ref": "flow.inputs.nope"}}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("flow.inputs.nope" in e for e in errors), errors)

    # 存在しない段 id を参照したら失敗すること
    def test_missing_node_ref_is_reported(self):
        flow = self._flow(lambda f: f["nodes"][1]["inputs"].update({"value": {"$ref": "nodes.ghost.outputs.result"}}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("nodes.ghost" in e for e in errors), errors)

    # outputs の中の存在しない参照も失敗すること
    def test_missing_ref_in_outputs_is_reported(self):
        flow = self._flow(lambda f: f["outputs"].update({"other": {"$ref": "nodes.none.outputs.x"}}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any(e.startswith("outputs") and "nodes.none" in e for e in errors), errors)

    # outputs に不正な形の $ref があれば失敗すること
    def test_malformed_ref_in_outputs_is_reported(self):
        flow = self._flow(lambda f: f["outputs"].update({"other": {"$ref": "flow.outputs.x"}}))
        errors = check_flow_examples.check_flow(flow)
        self.assertTrue(any("形が不正" in e for e in errors), errors)

    # 段の形が辞書でない・nodes が配列でない場合も失敗すること
    def test_broken_node_shapes_are_reported(self):
        flow = self._flow(lambda f: f.update({"nodes": "x"}))
        self.assertTrue(check_flow_examples.check_flow(flow))
        flow = self._flow(lambda f: f["nodes"].append("not-a-dict"))
        self.assertTrue(check_flow_examples.check_flow(flow))

    # ファイルが JSON として壊れている場合は失敗の理由を返すこと
    def test_invalid_json_file_is_reported(self):
        path = self._write("broken.json", "{ not json")
        errors = check_flow_examples.check_file(path)
        self.assertEqual(len(errors), 1)
        self.assertIn("JSON", errors[0])

    # 存在しないファイルは読み込み失敗として返すこと
    def test_missing_file_is_reported(self):
        errors = check_flow_examples.check_file(os.path.join(self.tmp, "none.json"))
        self.assertEqual(len(errors), 1)

    # main: 正常なファイルだけなら終了コード 0 を返すこと
    def test_main_returns_zero_for_valid_file(self):
        path = self._write("ok.json", VALID_FLOW)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = check_flow_examples.main([path])
        self.assertEqual(code, 0)
        self.assertIn("OK", buf.getvalue())

    # main: 失敗があれば終了コード 1 を返し、ファイル名と理由を表示すること
    def test_main_returns_one_and_prints_reason_for_failure(self):
        bad = copy.deepcopy(VALID_FLOW)
        bad["outputs"]["result"] = {"$ref": "nodes.ghost.outputs.result"}
        path = self._write("bad-flow.json", bad)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = check_flow_examples.main([path])
        out = buf.getvalue()
        self.assertEqual(code, 1)
        self.assertIn("bad-flow.json", out)
        self.assertIn("nodes.ghost", out)

    # main: 失敗を1件ずつ別の行として表示すること
    def test_main_prints_each_failure_on_its_own_line(self):
        bad = copy.deepcopy(VALID_FLOW)
        bad.pop("schema_version")
        bad["nodes"][0]["component"] = "missing"
        path = self._write("many.json", bad)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = check_flow_examples.main([path])
        ng_lines = [line for line in buf.getvalue().splitlines() if line.startswith("NG:")]
        self.assertEqual(code, 1)
        self.assertGreaterEqual(len(ng_lines), 2)

    # 引数なしの既定の検査で、docs/examples の既存フロー定義が全件通ること
    def test_existing_examples_pass(self):
        paths = check_flow_examples.default_paths()
        self.assertTrue(paths, "docs/examples に JSON がありません")
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = check_flow_examples.main([])
        self.assertEqual(code, 0, buf.getvalue())


if __name__ == "__main__":
    unittest.main()
