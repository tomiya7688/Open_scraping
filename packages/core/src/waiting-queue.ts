import { BoundedQueue, type BoundedTakeResult } from "./bounded-queue.js";

/*
{
  "責務": "待機の時間上限を測る注入可能な時計",
  "フィールド": "setTimer: ms後にfnを呼ぶ予約を行いキャンセル関数を返す"
}
*/
export interface WaitClock {
  setTimer(fn: () => void, ms: number): () => void;
}

/*
{
  "責務": "待機付き投入の結果を表す判別共用体",
  "フィールド": "ok=true なら受理済み / ok=false の reason=timeout は待機が上限時間を超えたこと"
}
*/
export type WaitOfferResult = { ok: true } | { ok: false; reason: "timeout" };

/*
{
  "責務": "実時間の setTimeout を使う既定の時計",
  "戻り値": "WaitClock"
}
*/
export const systemWaitClock: WaitClock = {
  setTimer(fn, ms) {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};

/*
{
  "責務": "満杯時に呼び出し側が待てる有界キュー（バックプレッシャー発動）",
  "処理": "offerWaitは空きがあれば即受理し、満杯ならFIFOの待機者になる。takeで空きができると先頭の待機者の要素を投入して起こす。timeoutMsを超えた待機者は拒否の値で解決する",
  "フィールド": "queue: 内部の有界キュー / waiters: 待機者のFIFO / clock: 注入された時計",
  "副作用": "タイマー予約と待機者Promiseの解決",
  "エラー": "timeoutMs が0以上の有限数でなければ RangeError"
}
*/
export class WaitingBoundedQueue<T> {
  private readonly queue: BoundedQueue<T>;
  private readonly waiters: Array<{
    item: T;
    resolve: (r: WaitOfferResult) => void;
    cancel: () => void;
  }> = [];

  /*
  {
    "責務": "待機付きキューを生成する",
    "引数": "capacity: 上限件数 / clock: 時計（省略時は実時間）",
    "エラー": "capacity 不正は RangeError"
  }
  */
  constructor(
    capacity: number,
    private readonly clock: WaitClock = systemWaitClock,
  ) {
    this.queue = new BoundedQueue<T>(capacity);
  }

  /*
  {
    "責務": "現在の保持件数を返す",
    "戻り値": "キュー内の件数"
  }
  */
  get size(): number {
    return this.queue.size;
  }

  /*
  {
    "責務": "待機中の投入者数を返す",
    "戻り値": "待機者数"
  }
  */
  get waiting(): number {
    return this.waiters.length;
  }

  /*
  {
    "責務": "要素を投入し、満杯なら空きを timeoutMs まで待つ",
    "処理": "待機者がいる間は割り込まず順番を守る。timeoutMs=0 は待たず即拒否する",
    "引数": "item: 投入要素 / timeoutMs: 待機の上限ミリ秒",
    "戻り値": "受理時 { ok: true }、時間切れ時 { ok: false, reason: \"timeout\" } のPromise",
    "エラー": "timeoutMs が不正なら RangeError"
  }
  */
  offerWait(item: T, timeoutMs: number): Promise<WaitOfferResult> {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError("timeoutMs は0以上の有限数である必要があります");
    }
    // 先行する待機者がいなければ即時の投入を試みる
    if (this.waiters.length === 0 && this.queue.offer(item).ok) {
      return Promise.resolve({ ok: true });
    }
    if (timeoutMs === 0) {
      return Promise.resolve({ ok: false, reason: "timeout" });
    }
    return new Promise((resolve) => {
      const waiter = {
        item,
        resolve,
        cancel: () => {},
      };
      waiter.cancel = this.clock.setTimer(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) {
          this.waiters.splice(i, 1);
          resolve({ ok: false, reason: "timeout" });
        }
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /*
  {
    "責務": "先頭要素を取り出し、空いた枠で待機者を起こす",
    "戻り値": "BoundedQueue.take と同じ結果"
  }
  */
  take(): BoundedTakeResult<T> {
    const result = this.queue.take();
    if (result.ok) {
      const next = this.waiters.shift();
      if (next) {
        next.cancel();
        this.queue.offer(next.item);
        next.resolve({ ok: true });
      }
    }
    return result;
  }
}
