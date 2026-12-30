/*
{
  "責務": "複数の並列処理で1つの総量の上限を分け合う共有予算を表す",
  "フィールド": "reserve: 残量から amount を確保する / release: 確保した amount を残量へ戻す（limit を超えない） / remaining: 現在の残量を返す",
  "補足": "I/O を行わない純粋な型。Node の単一スレッドで同期的に判定するため、判定と更新の間に割り込まれない"
}
*/
export type SharedBudget = {
  reserve(amount: number): SharedBudgetReserveResult;
  release(amount: number): number;
  remaining(): number;
};

/*
{
  "責務": "reserve の結果を表す",
  "値": "ok:true なら確保成功、ok:false なら reason で失敗理由を示す",
  "フィールド": "ok: 確保できたか / reason: 失敗理由（exhausted: 残量不足 / invalid_amount: amount が1以上の整数でない） / remaining: 操作後の残量",
  "補足": "失敗時は残量を変更しない（部分的に予約しない）"
}
*/
export type SharedBudgetReserveResult =
  | { ok: true; remaining: number }
  | { ok: false; reason: "exhausted" | "invalid_amount"; remaining: number };

/*
{
  "責務": "amount が1以上の整数かを判定する",
  "処理": "数値であり、整数で、1以上であれば真を返す。それ以外（NaN・小数・0以下・非数値）は偽を返す",
  "引数": "amount: 判定対象の値",
  "戻り値": "1以上の整数なら true、そうでなければ false",
  "エラー": "投げない"
}
*/
function isPositiveInteger(amount: unknown): amount is number {
  return typeof amount === "number" && Number.isInteger(amount) && amount >= 1;
}

/*
{
  "責務": "総量 limit を上限とする共有予算を作る",
  "処理": "limit が1以上の整数であることを検査する。残量を limit で初期化し、reserve・release・remaining を持つオブジェクトを返す。判定と更新は同期的に行う",
  "引数": "limit: 総量の上限（1以上の整数）",
  "戻り値": "SharedBudget オブジェクト（新規生成、呼び出しごとに独立した状態）",
  "エラー": "limit が1以上の整数でない場合、RangeError を投げる（呼び出し側の誤り）"
}
*/
export function createSharedBudget(limit: number): SharedBudget {
  if (!isPositiveInteger(limit)) {
    throw new RangeError("limit: 1以上の整数が必要です");
  }

  // 現在の残量。0 以上 limit 以下に保つ
  let available: number = limit;

  return {
    /*
    {
      "責務": "残量から amount を確保する",
      "処理": "amount が不正なら invalid_amount を返す。残量が amount 未満なら exhausted を返し、残量は変えない。足りれば残量から amount を引いて ok:true を返す（部分予約はしない）",
      "引数": "amount: 確保する量（1以上の整数）",
      "戻り値": "ok:true と操作後の残量、または ok:false と reason と残量",
      "エラー": "例外は投げない"
    }
    */
    reserve(amount: number): SharedBudgetReserveResult {
      if (!isPositiveInteger(amount)) {
        return { ok: false, reason: "invalid_amount", remaining: available };
      }
      if (amount > available) {
        return { ok: false, reason: "exhausted", remaining: available };
      }
      available -= amount;
      return { ok: true, remaining: available };
    },

    /*
    {
      "責務": "確保済みの amount を残量へ戻す",
      "処理": "amount が不正なら何もせず現在の残量を返す。残量に amount を足すが、limit を超えては増やさない。戻す量が未確保分を超えても limit で頭打ちにする",
      "引数": "amount: 戻す量（1以上の整数）",
      "戻り値": "操作後の残量",
      "エラー": "例外は投げない（不正な amount は無視する）"
    }
    */
    release(amount: number): number {
      if (!isPositiveInteger(amount)) {
        return available;
      }
      available = Math.min(limit, available + amount);
      return available;
    },

    /*
    {
      "責務": "現在の残量を返す",
      "処理": "内部の残量をそのまま返す。状態は変更しない",
      "引数": "なし",
      "戻り値": "現在の残量（0 以上 limit 以下の整数）",
      "エラー": "投げない"
    }
    */
    remaining(): number {
      return available;
    },
  };
}
