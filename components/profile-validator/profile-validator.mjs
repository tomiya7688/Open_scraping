/*
{
  "責務": "プロファイル（components の配列）を、与えられた既知の部品カタログと照らし合わせ、未知の component_id・未知の operation・component_id の重複を一覧で返す",
  "処理": "入力の形を検査し、components を 1 件ずつ確かめる。カタログに無い component_id、カタログに無い operation、2 回以上現れる component_id を集計する。外部へは何も送らず、ファイルも書かない",
  "引数": "inputs: { profile: { components: [ { component_id: 文字列, operations: 文字列の配列 } ] }, catalog: { component_id: [operation 名] } }。components は 200 件まで",
  "戻り値": "成功 { ok: true, value: { valid, unknown_component_ids, unknown_operations, duplicate_component_ids } }、失敗 { ok: false, reason }。valid は 3 つの一覧がすべて空の時に true",
  "補足": [
    "catalog が無い場合は失敗にする（既知の範囲を推測しないため）",
    "失敗の reason は小文字の英字と下線で表す（shim がそのままエラーコードにする）",
    "未知の component_id に属する operation は判定できないため unknown_operations に入れない",
    "unknown_operations は（component_id, operation）の組で重複を除く"
  ]
}
*/

// 1 回の検査で受け付ける components の上限件数
const MAX_COMPONENTS = 200;

/*
{
  "責務": { "fail": "失敗結果を作る" },
  "処理": [ "reason を入れた失敗オブジェクトを返す" ],
  "引数": { "reason": "失敗理由のコード" },
  "戻り値": { "result": "{ ok: false, reason }" }
}
*/
function fail(reason) {
  return { ok: false, reason };
}

/*
{
  "責務": { "isPlainObject": "値が配列でない通常のオブジェクトかを判定する" },
  "処理": [ "null・配列・非オブジェクトを除外する" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "通常のオブジェクトなら true" }
}
*/
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/*
{
  "責務": { "isNonEmptyString": "値が空でない文字列かを判定する" },
  "処理": [ "文字列型かつ長さ 1 以上かを見る" ],
  "引数": { "value": "判定する値" },
  "戻り値": { "result": "空でない文字列なら true" }
}
*/
function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

/*
{
  "責務": { "readCatalog": "部品カタログを component_id から operation 名の集合への Map に変換する" },
  "処理": [
    "catalog が通常のオブジェクトかを確かめる",
    "各値が空でない文字列の配列かを確かめる",
    "component_id ごとに operation 名の Set を作る"
  ],
  "引数": { "catalog": "{ component_id: [operation 名] } の形の入力" },
  "戻り値": { "result": "成功 { ok: true, value: Map } または失敗 { ok: false, reason: \"invalid_catalog\" }" },
  "エラー": { "invalid_catalog": "オブジェクトでない、または値が文字列の配列でない" }
}
*/
function readCatalog(catalog) {
  if (!isPlainObject(catalog)) return fail("invalid_catalog");
  const known = new Map();
  for (const componentId of Object.keys(catalog)) {
    const operations = catalog[componentId];
    if (!Array.isArray(operations) || !operations.every(isNonEmptyString)) return fail("invalid_catalog");
    known.set(componentId, new Set(operations));
  }
  return { ok: true, value: known };
}

/*
{
  "責務": { "validateProfile": "プロファイルを既知カタログと照らし、未知の部品・未知の operation・component_id の重複を一覧にする" },
  "処理": [
    "inputs・profile・catalog の形を検査する",
    "components が 200 件を超えたら失敗にする",
    "各 components 要素の component_id と operations の形を検査する",
    "component_id ごとの出現回数から重複を集める",
    "カタログに無い component_id を集め、既知の component_id については未知の operation を組で集める"
  ],
  "引数": { "inputs": "{ profile, catalog }。profile は { components }、catalog は { component_id: [operation 名] }" },
  "戻り値": {
    "result": "成功 { ok: true, value: { valid, unknown_component_ids, unknown_operations, duplicate_component_ids } } または失敗 { ok: false, reason }"
  },
  "エラー": {
    "invalid_input": "inputs がオブジェクトでない",
    "missing_profile": "profile が無い",
    "invalid_profile": "profile がオブジェクトでない、または components が配列でない",
    "too_many_components": "components が 200 件を超える",
    "invalid_component": "要素が component_id・operations の形を満たさない",
    "missing_catalog": "catalog が無い",
    "invalid_catalog": "catalog の形が不正"
  },
  "副作用": "なし（純粋関数。ネットワーク・ファイル書込みは行わない）"
}
*/
export function validateProfile(inputs) {
  if (!isPlainObject(inputs)) return fail("invalid_input");
  const { profile, catalog } = inputs;
  if (profile === undefined || profile === null) return fail("missing_profile");
  if (!isPlainObject(profile) || !Array.isArray(profile.components)) return fail("invalid_profile");
  if (profile.components.length > MAX_COMPONENTS) return fail("too_many_components");
  if (catalog === undefined || catalog === null) return fail("missing_catalog");

  // 各要素の形を先に確かめ、以降は整った配列だけを扱う
  for (const entry of profile.components) {
    if (!isPlainObject(entry) || !isNonEmptyString(entry.component_id)) return fail("invalid_component");
    if (!Array.isArray(entry.operations) || !entry.operations.every(isNonEmptyString)) return fail("invalid_component");
  }

  const catalogResult = readCatalog(catalog);
  if (!catalogResult.ok) return catalogResult;
  const known = catalogResult.value;

  // component_id ごとの出現回数（挿入順を保つ Map）
  const counts = new Map();
  for (const entry of profile.components) {
    counts.set(entry.component_id, (counts.get(entry.component_id) ?? 0) + 1);
  }
  const duplicateComponentIds = [...counts].filter(([, count]) => count > 1).map(([componentId]) => componentId);

  const unknownComponentIds = new Set();
  const unknownOperations = [];
  // 同じ（component_id, operation）の組を 1 回だけ報告するための印
  const reportedPairs = new Set();
  for (const entry of profile.components) {
    if (!known.has(entry.component_id)) {
      unknownComponentIds.add(entry.component_id);
      continue;
    }
    const allowed = known.get(entry.component_id);
    for (const operation of entry.operations) {
      if (allowed.has(operation)) continue;
      const pairKey = JSON.stringify([entry.component_id, operation]);
      if (reportedPairs.has(pairKey)) continue;
      reportedPairs.add(pairKey);
      unknownOperations.push({ component_id: entry.component_id, operation });
    }
  }

  const value = {
    valid: unknownComponentIds.size === 0 && unknownOperations.length === 0 && duplicateComponentIds.length === 0,
    unknown_component_ids: [...unknownComponentIds],
    unknown_operations: unknownOperations,
    duplicate_component_ids: duplicateComponentIds
  };
  return { ok: true, value };
}
