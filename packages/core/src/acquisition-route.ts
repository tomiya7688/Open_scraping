/*
{
  "責務": "取得経路1件の定義を表す",
  "フィールド": "id: 経路の識別子（空でない文字列） / capabilities: この経路が提供する capability の一覧 / priority: 小さいほど先に選ばれる優先度（有限な数） / enabled: 有効かどうか",
  "補足": "入力として読むだけで、関数はこの型の値を書き換えない"
}
*/
export type AcquisitionRoute = {
  id: string;
  capabilities: string[];
  priority: number;
  enabled: boolean;
};

/*
{
  "責務": "失敗の理由の種類を表す",
  "値": "timeout: 時間切れ / blocked: 相手に拒否された / http_error: HTTP エラー / other: その他",
  "補足": "I/O を行わない純粋な型"
}
*/
export type AcquisitionFailureReason = "timeout" | "blocked" | "http_error" | "other";

/*
{
  "責務": "経路の失敗記録1件を表す",
  "フィールド": "routeId: 失敗した経路の id / reason: 失敗の理由",
  "補足": "recordFailure が state.failures に追加する"
}
*/
export type AcquisitionFailure = {
  routeId: string;
  reason: AcquisitionFailureReason;
};

/*
{
  "責務": "経路の定義と失敗の記録をまとめた状態を表す",
  "フィールド": "routes: 経路の定義の配列（順序は同点時の選択順に使う） / failures: 失敗記録の配列（記録された順）",
  "補足": "recordFailure の入出力に使う。selectRoute へは routes を渡す"
}
*/
export type AcquisitionRouteState = {
  routes: AcquisitionRoute[];
  failures: AcquisitionFailure[];
};

/*
{
  "責務": "selectRoute の戻り値を表す",
  "値": "成功: { ok: true, route, fallbacks } / 候補なし: { ok: false, reason: \"no_route\", missing } / 不正入力: { ok: false, reason: \"invalid_input\" }",
  "補足": "例外は投げず、失敗は reason で区別する"
}
*/
export type RouteSelection =
  | { ok: true; route: string; fallbacks: string[] }
  | { ok: false; reason: "no_route"; missing: string[] }
  | { ok: false; reason: "invalid_input" };

// 失敗理由の許可された値の一覧
const FAILURE_REASONS: readonly string[] = ["timeout", "blocked", "http_error", "other"];

// この回数以上 blocked が記録された経路を無効化する
const BLOCKED_DISABLE_THRESHOLD = 2;

/*
{
  "責務": "入力された経路の配列が正しい形か確かめ、読み取り用の複製を作る",
  "処理": "配列であること、各要素がオブジェクトで id が空でない文字列、capabilities が文字列の配列、priority が有限な数、enabled が真偽値であることを確認する。正しければ各要素を複製して返す。1件でも不正なら null を返す",
  "引数": "value: 検査対象の値（経路の配列であるべき）",
  "戻り値": "検証済みの AcquisitionRoute の配列、または不正な場合 null",
  "補足": "I/O と例外を使わない。複製により呼び出し側の配列を変更しない"
}
*/
function readRoutes(value: unknown): AcquisitionRoute[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const routes: AcquisitionRoute[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null) {
      return null;
    }
    const route = item as { id?: unknown; capabilities?: unknown; priority?: unknown; enabled?: unknown };
    if (typeof route.id !== "string" || route.id.trim() === "") {
      return null;
    }
    if (!Array.isArray(route.capabilities) || !route.capabilities.every((c) => typeof c === "string")) {
      return null;
    }
    if (typeof route.priority !== "number" || !Number.isFinite(route.priority)) {
      return null;
    }
    if (typeof route.enabled !== "boolean") {
      return null;
    }
    routes.push({
      id: route.id,
      capabilities: [...(route.capabilities as string[])],
      priority: route.priority,
      enabled: route.enabled,
    });
  }
  return routes;
}

/*
{
  "責務": "要求に合う取得経路を1つ選ぶ",
  "処理": "routes のうち enabled が true の経路だけを候補にする。各候補について required に不足している capability を求める。不足がない候補が1つ以上あれば、priority の小さい順（同点は配列の順）に並べ、先頭を route、残りの id を fallbacks とする。不足がない候補が無ければ、不足数が最も少ない候補（同数なら priority・配列の順）の不足分を missing とする。候補が無い場合は required 全体を missing とする。I/O は行わない",
  "引数": "routes: 経路定義の配列（読み取り専用） / required: 必要な capability の配列",
  "戻り値": "選べた場合 { ok: true, route, fallbacks }、選べない場合 { ok: false, reason: \"no_route\", missing }、入力が不正な場合 { ok: false, reason: \"invalid_input\" }",
  "エラー": "例外は投げない。配列でない、id が空、priority が数値でない、required が文字列の配列でない場合は invalid_input を返す",
  "補足": "fallbacks は満たす候補のみを priority 順に並べたもの。同点は配列の順で決める"
}
*/
export function selectRoute(routes: readonly AcquisitionRoute[], required: readonly string[]): RouteSelection {
  const validRoutes = readRoutes(routes);
  if (validRoutes === null) {
    return { ok: false, reason: "invalid_input" };
  }
  if (!Array.isArray(required) || !required.every((c) => typeof c === "string")) {
    return { ok: false, reason: "invalid_input" };
  }

  // 有効な経路ごとに、不足している capability と配列上の位置を保持する
  const candidates: { id: string; priority: number; index: number; missing: string[] }[] = [];
  validRoutes.forEach((route, index) => {
    if (!route.enabled) {
      return;
    }
    const missing = required.filter((c) => !route.capabilities.includes(c));
    candidates.push({ id: route.id, priority: route.priority, index, missing });
  });

  if (candidates.length === 0) {
    return { ok: false, reason: "no_route", missing: [...required] };
  }

  // 優先度の小さい順、同点は配列の順で並べる（比較関数で安定に決める）
  const byPriority = (a: { priority: number; index: number }, b: { priority: number; index: number }) =>
    a.priority - b.priority || a.index - b.index;

  const satisfied = candidates.filter((c) => c.missing.length === 0).sort(byPriority);
  const first = satisfied[0];
  if (first === undefined) {
    // 全候補が満たさない場合、不足数が最も少ない候補の不足分を返す
    const best = [...candidates].sort((a, b) => a.missing.length - b.missing.length || byPriority(a, b))[0];
    return { ok: false, reason: "no_route", missing: best === undefined ? [...required] : best.missing };
  }

  return {
    ok: true,
    route: first.id,
    fallbacks: satisfied.slice(1).map((c) => c.id),
  };
}

/*
{
  "責務": "経路の失敗理由を記録した新しい状態を返す",
  "処理": "state の失敗記録と経路定義を複製し、routeId と reason の失敗記録を末尾に追加する。同じ経路の blocked が2回以上になったら、その経路の enabled を false にする。元の state は変更しない。I/O は行わない",
  "引数": "state: 現在の経路の状態（読み取り専用） / routeId: 失敗した経路の id / reason: 失敗の理由（timeout・blocked・http_error・other のいずれか）",
  "戻り値": "失敗を記録し、必要なら無効化した新しい AcquisitionRouteState",
  "エラー": "state の形が不正な場合 TypeError、reason が4種のいずれでもない場合 TypeError、routeId が state.routes に無い場合 RangeError を投げる",
  "補足": "無効化は blocked の累計で判定し、一度無効化した経路は再び有効にしない"
}
*/
export function recordFailure(
  state: AcquisitionRouteState,
  routeId: string,
  reason: AcquisitionFailureReason,
): AcquisitionRouteState {
  if (typeof state !== "object" || state === null || !Array.isArray(state.routes) || !Array.isArray(state.failures)) {
    throw new TypeError("state: routes と failures の配列が必要です");
  }
  if (!FAILURE_REASONS.includes(reason)) {
    throw new TypeError("reason: timeout・blocked・http_error・other のいずれかが必要です");
  }
  if (!state.routes.some((r) => r.id === routeId)) {
    throw new RangeError(`routeId: 未知の経路です（${String(routeId)}）`);
  }

  // 元の state を変えないため、失敗記録と経路定義をそれぞれ複製する
  const failures: AcquisitionFailure[] = state.failures.map((f) => ({ routeId: f.routeId, reason: f.reason }));
  failures.push({ routeId, reason });

  // 同じ経路の blocked の累計で無効化を判定する
  const blockedCount = failures.filter((f) => f.routeId === routeId && f.reason === "blocked").length;
  const disable = reason === "blocked" && blockedCount >= BLOCKED_DISABLE_THRESHOLD;

  const routes: AcquisitionRoute[] = state.routes.map((r) => ({
    id: r.id,
    capabilities: [...r.capabilities],
    priority: r.priority,
    enabled: r.id === routeId && disable ? false : r.enabled,
  }));

  return { routes, failures };
}
