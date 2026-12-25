/*
{
  "責務": "取得経路の選択と失敗理由の統一を行う純粋関数を提供する",
  "処理": "planAcquisitionで要求capabilitiesを満たす未失敗の経路をcost昇順（同costはid辞書順）に並べる。normalizeFailureで失敗原因をcode/retryableへ正規化する",
  "引数": "モジュールの公開関数はそれぞれの宣言直前のコメントを参照",
  "戻り値": "各関数の戻り値はそれぞれの宣言直前のコメントを参照",
  "副作用": {},
  "補足": [
    "通信・ファイル書込は行わない（Node標準のみ、純粋関数）",
    "Host統合は後続作業"
  ]
}
*/

// タイムアウトを示す文字列の判定パターン
const TIMEOUT_PATTERN = /timeout|timed out|etimedout/i;

/*
{
  "責務": "取得経路の中から要求を満たす最安の経路と、失敗時のfallback順序を決める",
  "処理": [
    "routesのうち、id文字列・cost有限数・capabilities配列を満たす正しい項目だけを残す",
    "requiredの全capabilityを持ち、failedに含まれない経路を選ぶ",
    "cost昇順、同costはid辞書順で並べる",
    "並べた先頭から順にfallback候補としてidを返す。候補が無い場合はno_capable_routeを返す"
  ],
  "引数": {
    "routes": "{id: string, capabilities: string[], cost: number} の配列",
    "required": "要求capabilityの文字列配列",
    "failed": "既に失敗した経路idの配列"
  },
  "戻り値": {
    "成功": "{ok: true, order: 候補idの配列（先頭が第一選択）}",
    "失敗": "{ok: false, reason: \"no_capable_route\"}"
  },
  "エラー": {
    "no_capable_route": "要求を満たし、かつ未失敗の経路が1件も無い"
  },
  "補足": [
    "配列以外の入力はそれぞれ空配列として扱う",
    "不正な経路項目は例外にせず候補から除外する",
    "引数自体が null の場合は未指定と同じく空オブジェクトとして扱う"
  ]
}
*/
export function planAcquisition(arg) {
  // 引数が null・未指定の場合は空オブジェクトとして扱う
  const { routes, required, failed } = arg ?? {};
  // 入力が配列でない場合は空として扱う
  const routeList = Array.isArray(routes) ? routes : [];
  const need = Array.isArray(required) ? required : [];
  const failedSet = new Set(Array.isArray(failed) ? failed : []);

  // 不正な項目を除外し、要求を満たす未失敗の経路だけを残す
  const candidates = routeList.filter((route) => {
    if (route === null || typeof route !== "object") return false;
    if (typeof route.id !== "string") return false;
    if (typeof route.cost !== "number" || !Number.isFinite(route.cost)) return false;
    if (!Array.isArray(route.capabilities)) return false;
    if (failedSet.has(route.id)) return false;
    return need.every((cap) => route.capabilities.includes(cap));
  });

  // cost昇順、同costはid辞書順で並べる
  candidates.sort((a, b) => {
    if (a.cost !== b.cost) return a.cost - b.cost;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

  // 候補が無ければ要求を満たす経路が無いと判定する
  if (candidates.length === 0) {
    return { ok: false, reason: "no_capable_route" };
  }
  return { ok: true, order: candidates.map((route) => route.id) };
}

/*
{
  "責務": "さまざまな形の失敗原因を、code（timeout/blocked/not_found/unknown）とretryableへ統一する",
  "処理": [
    "rawがオブジェクトならstatus/statusCodeを、数値ならそれ自体をHTTPステータスとして取り出す",
    "HTTPステータスが403または429ならblocked、404ならnot_foundとする",
    "ステータスで決まらない場合は、message/code/name/文字列からタイムアウト表現を探す",
    "該当が無ければunknownとする",
    "retryableはtimeoutとunknownでtrue、それ以外でfalse"
  ],
  "引数": {
    "raw": "失敗の原因。数値（HTTPステータス）、文字列、またはstatus/statusCode/message/code/nameを持つオブジェクト"
  },
  "戻り値": {
    "code": "timeout | blocked | not_found | unknown のいずれか",
    "retryable": "再試行してよいかの真偽値"
  },
  "補足": [
    "HTTPステータスによる判定をタイムアウト文字列の判定より優先する",
    "例外は投げず、判定できない入力はunknownとする"
  ]
}
*/
export function normalizeFailure(raw) {
  // HTTPステータスとテキストの候補を取り出す
  let status;
  const texts = [];
  if (typeof raw === "number") {
    status = raw;
  } else if (typeof raw === "string") {
    texts.push(raw);
  } else if (raw !== null && typeof raw === "object") {
    status = raw.status ?? raw.statusCode;
    for (const key of ["message", "code", "name"]) {
      if (typeof raw[key] === "string") texts.push(raw[key]);
    }
  }

  // ステータスによる判定を優先する
  let code;
  if (status === 403 || status === 429) {
    code = "blocked";
  } else if (status === 404) {
    code = "not_found";
  } else if (texts.some((t) => TIMEOUT_PATTERN.test(t))) {
    code = "timeout";
  } else {
    code = "unknown";
  }

  // 再試行可否はtimeoutとunknownだけ真とする
  const retryable = code === "timeout" || code === "unknown";
  return { code, retryable };
}
