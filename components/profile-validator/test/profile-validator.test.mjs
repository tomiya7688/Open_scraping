import assert from "node:assert/strict";
import test from "node:test";

import { validateProfile } from "../profile-validator.mjs";

// 既知カタログの例（部品ごとの operation 名）
const CATALOG = {
  alpha: ["run", "stop"],
  beta: ["inspect"]
};

/*
{
  "責務": { "component": "部品 1 件の入力要素を作る" },
  "処理": [ "component_id と operations を持つオブジェクトを返す" ],
  "引数": { "component_id": "部品 ID", "operations": "operation 名の配列" },
  "戻り値": { "result": "{ component_id, operations }" }
}
*/
function component(component_id, operations = []) {
  return { component_id, operations };
}

test("既知の部品と operation だけなら valid になり、一覧はすべて空", () => {
  const r = validateProfile({ profile: { components: [component("alpha", ["run"]), component("beta")] }, catalog: CATALOG });
  assert.deepEqual(r, {
    ok: true,
    value: { valid: true, unknown_component_ids: [], unknown_operations: [], duplicate_component_ids: [] }
  });
});

test("未知の component_id を一覧にする", () => {
  const r = validateProfile({ profile: { components: [component("gamma", ["x"]), component("alpha")] }, catalog: CATALOG });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.unknown_component_ids, ["gamma"]);
  assert.deepEqual(r.value.unknown_operations, []);
  assert.equal(r.value.valid, false);
});

test("既知の部品の未知の operation を組で一覧にする", () => {
  const r = validateProfile({ profile: { components: [component("alpha", ["run", "fly"])] }, catalog: CATALOG });
  assert.deepEqual(r.value.unknown_operations, [{ component_id: "alpha", operation: "fly" }]);
  assert.equal(r.value.valid, false);
});

test("未知の部品に属する operation は unknown_operations に入れない", () => {
  const r = validateProfile({ profile: { components: [component("gamma", ["fly"])] }, catalog: CATALOG });
  assert.deepEqual(r.value.unknown_component_ids, ["gamma"]);
  assert.deepEqual(r.value.unknown_operations, []);
});

test("同じ component_id の重複を一覧にする（重複は 1 回だけ載せる）", () => {
  const r = validateProfile({
    profile: { components: [component("alpha"), component("beta"), component("alpha"), component("alpha")] },
    catalog: CATALOG
  });
  assert.deepEqual(r.value.duplicate_component_ids, ["alpha"]);
  assert.equal(r.value.valid, false);
});

test("同じ未知 operation を重複して書いても 1 件にする", () => {
  const r = validateProfile({
    profile: { components: [component("alpha", ["fly", "fly"]), component("alpha", ["fly"])] },
    catalog: CATALOG
  });
  assert.deepEqual(r.value.unknown_operations, [{ component_id: "alpha", operation: "fly" }]);
  assert.deepEqual(r.value.duplicate_component_ids, ["alpha"]);
});

test("components が空なら valid になる", () => {
  const r = validateProfile({ profile: { components: [] }, catalog: CATALOG });
  assert.equal(r.value.valid, true);
});

test("components は 200 件まで受け付け、201 件は too_many_components になる", () => {
  const ok = Array.from({ length: 200 }, () => component("alpha"));
  const ng = Array.from({ length: 201 }, () => component("alpha"));
  assert.equal(validateProfile({ profile: { components: ok }, catalog: CATALOG }).ok, true);
  assert.deepEqual(validateProfile({ profile: { components: ng }, catalog: CATALOG }), { ok: false, reason: "too_many_components" });
});

test("入力の形が不正なら対応する reason で失敗する", () => {
  assert.deepEqual(validateProfile(null), { ok: false, reason: "invalid_input" });
  assert.deepEqual(validateProfile({ catalog: CATALOG }), { ok: false, reason: "missing_profile" });
  assert.deepEqual(validateProfile({ profile: { components: "x" }, catalog: CATALOG }), { ok: false, reason: "invalid_profile" });
  assert.deepEqual(validateProfile({ profile: { components: [] } }), { ok: false, reason: "missing_catalog" });
  assert.deepEqual(validateProfile({ profile: { components: [] }, catalog: { alpha: "run" } }), { ok: false, reason: "invalid_catalog" });
});

test("要素の component_id や operations が不正なら invalid_component になる", () => {
  const bad = [
    { operations: [] },
    { component_id: "", operations: [] },
    { component_id: "alpha" },
    { component_id: "alpha", operations: ["run", 3] },
    "alpha"
  ];
  for (const entry of bad) {
    assert.deepEqual(validateProfile({ profile: { components: [entry] }, catalog: CATALOG }), { ok: false, reason: "invalid_component" });
  }
});

test("catalog に無い名前（プロトタイプの名前を含む）は未知として扱う", () => {
  const r = validateProfile({ profile: { components: [component("toString"), component("__proto__", ["x"])] }, catalog: CATALOG });
  assert.deepEqual(r.value.unknown_component_ids, ["toString", "__proto__"]);
});

test("入力を書き換えず、同じ入力から同じ結果を返す（純粋関数）", () => {
  const input = { profile: { components: [component("gamma"), component("alpha", ["fly"])] }, catalog: CATALOG };
  const before = JSON.stringify(input);
  const first = validateProfile(input);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(validateProfile(input), first);
});
