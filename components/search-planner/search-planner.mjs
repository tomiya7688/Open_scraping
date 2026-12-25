/*
{
  "責務": "検索計画の純粋関数。選択された検索先への件数配分と簡単プロファイル作成",
  "補足": "外部ライブラリなし。副作用なし。"
}
*/

/*
{
  "責務": "検索先ごとの件数を均等または重み付きで決定的に配分する",
  "処理": "重み省略時は全て1。重み合計で按分した床値を配り、余りは重み>0の先へ入力順に1件ずつ配る。重み合計0なら total が0の時のみ成功",
  "引数": "total: 0以上の整数 / sources: 選択された検索先名の配列 / weights: 省略可。sourcesと同じ長さの0以上の整数配列。引数全体が null なら未指定（{}）と同じ扱い",
  "戻り値": "{ ok:true, allocations:[{source,count}] } または { ok:false, reason }。合計は必ず total と一致"
}
*/
export function allocateEqualShares(args) {
  // 引数が null なら未指定と同じ既定値として扱う
  const { total, sources, weights } = args ?? {};
  if (!Number.isInteger(total) || total < 0) {
    return { ok: false, reason: 'total は0以上の整数が必要です' };
  }
  if (!Array.isArray(sources) || sources.length === 0) {
    return { ok: false, reason: 'sources は1件以上の配列が必要です' };
  }
  if (new Set(sources).size !== sources.length) {
    return { ok: false, reason: 'sources に重複名があります' };
  }
  let w;
  if (weights === undefined) {
    w = sources.map(() => 1);
  } else {
    if (!Array.isArray(weights) || weights.length !== sources.length) {
      return { ok: false, reason: 'weights の長さが sources と一致しません' };
    }
    if (!weights.every((x) => Number.isInteger(x) && x >= 0)) {
      return { ok: false, reason: 'weights は0以上の整数が必要です' };
    }
    w = weights;
  }
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    if (total === 0) {
      return { ok: true, allocations: sources.map((source) => ({ source, count: 0 })) };
    }
    return { ok: false, reason: 'weights の合計が0のため配分できません' };
  }
  const counts = w.map((x) => Math.floor((total * x) / sum));
  let rest = total - counts.reduce((a, b) => a + b, 0);
  // 余りは重み>0の先へ入力順に1件ずつ配る
  for (let i = 0; rest > 0; i = (i + 1) % counts.length) {
    if (w[i] > 0) {
      counts[i] += 1;
      rest -= 1;
    }
  }
  return { ok: true, allocations: sources.map((source, i) => ({ source, count: counts[i] })) };
}

/*
{
  "責務": "簡単なプロファイル設定オブジェクトを作る",
  "処理": "名前の空文字・検索先の空や重複・上限の不正を検査して凍結しない単純オブジェクトを返す",
  "引数": "name: 空でない文字列 / sources: 検索先名の配列 / perSourceLimit: 省略可。0以上の整数。引数全体が null なら未指定（{}）と同じ扱い",
  "戻り値": "{ ok:true, profile:{name,sources,perSourceLimit?} } または { ok:false, reason }"
}
*/
export function makeProfile(args) {
  // 引数が null なら未指定と同じ既定値として扱う
  const { name, sources, perSourceLimit } = args ?? {};
  if (typeof name !== 'string' || name.trim() === '') {
    return { ok: false, reason: 'name は空でない文字列が必要です' };
  }
  if (!Array.isArray(sources) || sources.length === 0 || new Set(sources).size !== sources.length) {
    return { ok: false, reason: 'sources は重複のない1件以上の配列が必要です' };
  }
  if (perSourceLimit !== undefined && (!Number.isInteger(perSourceLimit) || perSourceLimit < 0)) {
    return { ok: false, reason: 'perSourceLimit は0以上の整数が必要です' };
  }
  const profile = { name, sources: [...sources] };
  if (perSourceLimit !== undefined) profile.perSourceLimit = perSourceLimit;
  return { ok: true, profile };
}
