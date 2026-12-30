import assert from "node:assert/strict";
import test from "node:test";

import { validateProfile } from "../profile-validator.mjs";

// 既知の部品カタログ（テスト全体で共通）
const catalog = { alpha: ["run", "stop"], beta: ["go"] };

// 目的: inputs が通常のオブジェクトでない（null・未定義・配列・文字列・数値）時は invalid_input になること
test("inputs が通常のオブジェクトでなければ invalid_input", () => {
  for (const inputs of [null, undefined, [], "x", 42]) {
    const r = validateProfile(inputs);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_input");
  }
});

// 目的: profile と catalog の欠落・型違いを、それぞれ正しい reason で区別すること
test("profile と catalog の欠落と型違いを区別する", () => {
  assert.equal(validateProfile({ catalog }).reason, "missing_profile");
  assert.equal(validateProfile({ profile: null, catalog }).reason, "missing_profile");
  assert.equal(validateProfile({ profile: [], catalog }).reason, "invalid_profile");
  assert.equal(validateProfile({ profile: { components: "alpha" }, catalog }).reason, "invalid_profile");
  assert.equal(validateProfile({ profile: { components: [] } }).reason, "missing_catalog");
  assert.equal(validateProfile({ profile: { components: [] }, catalog: null }).reason, "missing_catalog");
});

// 目的: components の上限は 200 件ちょうどまで受け付け、201 件で too_many_components になること（境界）
test("components の上限 200 件の境界", () => {
  const entry = { component_id: "alpha", operations: ["run"] };
  const ok = validateProfile({ profile: { components: Array(200).fill(entry) }, catalog });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.valid, false); // alpha が重複している
  const ng = validateProfile({ profile: { components: Array(201).fill(entry) }, catalog });
  assert.equal(ng.reason, "too_many_components");
});

// 目的: catalog の形が不正（配列・値が配列でない・空文字の operation・数値の operation）なら invalid_catalog になること
test("catalog の形が不正なら invalid_catalog", () => {
  const profile = { components: [] };
  for (const bad of [[], { a: "run" }, { a: [""] }, { a: [1] }, { a: null }]) {
    assert.equal(validateProfile({ profile, catalog: bad }).reason, "invalid_catalog", JSON.stringify(bad));
  }
});

// 目的: components の要素が null・配列・component_id 空・数値・operations 欠落・operations 内の数値の時は invalid_component になること
test("components の要素の形が不正なら invalid_component", () => {
  const badEntries = [
    null,
    ["alpha"],
    { component_id: "", operations: [] },
    { component_id: 1, operations: [] },
    { component_id: "alpha" },
    { component_id: "alpha", operations: ["run", 2] },
  ];
  for (const entry of badEntries) {
    assert.equal(validateProfile({ profile: { components: [entry] }, catalog }).reason, "invalid_component");
  }
});

// 目的: 同じ component_id が2回以上現れると duplicate に入り、同じ未知 operation の組は1回だけ報告されること
test("重複と未知 operation の集計は組で重複を除く", () => {
  const r = validateProfile({
    profile: {
      components: [
        { component_id: "alpha", operations: ["run", "fly", "fly"] },
        { component_id: "alpha", operations: ["fly"] },
      ],
    },
    catalog,
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.duplicate_component_ids, ["alpha"]);
  assert.deepEqual(r.value.unknown_operations, [{ component_id: "alpha", operation: "fly" }]);
  assert.equal(r.value.valid, false);
});

// 目的: Object.prototype 由来の名前（constructor・__proto__）を既知の部品とみなさず、未知として報告すること
test("プロトタイプ由来の名前は未知の component_id になる", () => {
  const profile = JSON.parse(
    '{"components":[{"component_id":"constructor","operations":[]},{"component_id":"__proto__","operations":["x"]}]}',
  );
  const r = validateProfile({ profile, catalog });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.unknown_component_ids, ["constructor", "__proto__"]);
  assert.equal(r.value.valid, false);
});

// 目的: 既知の部品だけで重複も未知もなければ、valid が true になり一覧はすべて空であること（正常系の境界）
test("既知の部品だけなら valid が true", () => {
  const r = validateProfile({
    profile: {
      components: [
        { component_id: "beta", operations: ["go"] },
        { component_id: "alpha", operations: [] },
      ],
    },
    catalog,
  });
  assert.deepEqual(r.value, {
    valid: true,
    unknown_component_ids: [],
    unknown_operations: [],
    duplicate_component_ids: [],
  });
});
