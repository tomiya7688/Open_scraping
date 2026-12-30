import { evaluateStageMemory } from "@open-scraping/core";
import type { StageMemoryLimit, StageMemorySample, StageMemoryVerdict } from "@open-scraping/core";
import { sampleProcessRss } from "./rss-sampler.js";

/*
{
  "責務": "StageMemoryMonitor の生成オプションを表す",
  "フィールド": "limits: 段ごとのメモリ上限 / pidsOf: 段と担当 worker の pid を返す関数 / intervalMs: 測定間隔(ms、10 以上の整数) / onExceeded: 超過時に1回呼ばれる通知 / onError: 監視処理中の例外を受ける任意の関数",
  "補足": "onError が無い場合、監視中の例外は黙って次の周期へ進む"
}
*/
export interface StageMemoryMonitorOptions {
  limits: StageMemoryLimit[];
  pidsOf: () => Array<{ stage: string; pid: number }>;
  intervalMs: number;
  onExceeded: (verdict: Extract<StageMemoryVerdict, { ok: false }>) => void;
  onError?: (error: unknown) => void;
}

/*
{
  "責務": "段ごとの担当 worker の RSS を一定間隔で測り、上限を超えた段を通知する",
  "処理": "start で intervalMs ごとに pidsOf を呼んで pid を集め、段ごとに RSS の合計を取る（測れない pid は合計から外す）。evaluateStageMemory で上限と照合し、超過した段の組が前回通知と違う時だけ onExceeded を呼ぶ。stop でタイマーを止め、止めた後に届いた結果は捨てる",
  "フィールド": "limits: 検証済みの上限 / pidsOf: pid の供給元 / intervalMs: 測定間隔 / onExceeded: 超過通知 / onError: 例外の受け口（任意）/ timer: 動作中のタイマー（停止中は undefined）/ generation: start と stop ごとに増える世代番号 / busy: 測定中かどうか / lastNotifiedKey: 直前に通知した超過段の組",
  "副作用": "タイマーを作り unref する。sampleProcessRss で /proc などを読む",
  "エラー": "コンストラクタは不正な limits（配列でない・段名や値が不正・段名の重複）、intervalMs（10 以上の安全な整数でない）、関数でない引数に対して例外を投げる。監視中の例外は握りつぶさず onError に渡し、タイマーは止めない",
  "補足": [
    "測定が前回より長引いた周期は、その周期の測定を飛ばす（同時に複数の測定を走らせない）",
    "超過の組が変わらない限り onExceeded を繰り返し呼ばない"
  ]
}
*/
export class StageMemoryMonitor {
  readonly #limits: StageMemoryLimit[];
  readonly #pidsOf: StageMemoryMonitorOptions["pidsOf"];
  readonly #intervalMs: number;
  readonly #onExceeded: StageMemoryMonitorOptions["onExceeded"];
  readonly #onError: ((error: unknown) => void) | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #generation = 0;
  #busy = false;
  #lastNotifiedKey: string | undefined;

  /*
  {
    "責務": "監視オブジェクトを作り、設定を検証して保持する",
    "処理": "options がオブジェクトであることを確かめ、limits は evaluateStageMemory に検証させる。intervalMs は 10 以上の安全な整数、pidsOf と onExceeded は関数であることを確かめる。onError は指定された時だけ関数であることを確かめる。タイマーはまだ作らない",
    "引数": "options: StageMemoryMonitorOptions",
    "戻り値": "なし（コンストラクタ）",
    "エラー": "不正な設定は TypeError か RangeError を投げる"
  }
  */
  constructor(options: StageMemoryMonitorOptions) {
    if (typeof options !== "object" || options === null) {
      throw new TypeError("options: オブジェクトが必要です");
    }
    if (!Array.isArray(options.limits)) {
      throw new TypeError("limits: 配列が必要です");
    }
    // 上限の中身（段名・値・重複）は core の判定関数に検証させる（空の測定値と照合して検証だけ行う）
    evaluateStageMemory([], options.limits);

    if (!Number.isSafeInteger(options.intervalMs) || options.intervalMs < 10) {
      throw new RangeError("intervalMs: 10 以上の整数が必要です");
    }
    if (typeof options.pidsOf !== "function") {
      throw new TypeError("pidsOf: 関数が必要です");
    }
    if (typeof options.onExceeded !== "function") {
      throw new TypeError("onExceeded: 関数が必要です");
    }
    if (options.onError !== undefined && typeof options.onError !== "function") {
      throw new TypeError("onError: 関数が必要です");
    }

    this.#limits = [...options.limits];
    this.#pidsOf = options.pidsOf;
    this.#intervalMs = options.intervalMs;
    this.#onExceeded = options.onExceeded;
    this.#onError = options.onError;
  }

  /*
  {
    "責務": "一定間隔の測定を開始する",
    "処理": "動作中なら何もしない。世代番号を進め、直前の通知記録を消す。intervalMs ごとに tick を呼ぶタイマーを作り、unref して終了を妨げないようにする",
    "引数": "なし",
    "戻り値": "なし",
    "副作用": "タイマーを作る",
    "補足": [
      "stop の後に再度 start できる"
    ]
  }
  */
  start(): void {
    if (this.#timer !== undefined) return;

    this.#generation += 1;
    this.#lastNotifiedKey = undefined;
    const generation = this.#generation;

    const timer = setInterval(() => {
      void this.#tick(generation);
    }, this.#intervalMs);
    timer.unref();
    this.#timer = timer;
  }

  /*
  {
    "責務": "測定を止める",
    "処理": "世代番号を進めて、進行中の測定の結果が通知に使われないようにする。タイマーが動いていれば止める",
    "引数": "なし",
    "戻り値": "なし",
    "副作用": "タイマーを止める",
    "補足": [
      "何度呼んでも安全"
    ]
  }
  */
  stop(): void {
    this.#generation += 1;
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  /*
  {
    "責務": "1周期分の測定と判定を行い、超過があれば通知する",
    "処理": "測定中なら今回の周期を飛ばす。pidsOf の結果から段ごとの RSS 合計を作り、evaluateStageMemory で判定する。世代が変わっていれば結果を捨てる。超過がなければ通知記録を消す。超過があり、超過段の組が前回通知と違う時だけ onExceeded を呼ぶ。例外は onError に渡す",
    "引数": "generation: この周期を開始した時の世代番号",
    "戻り値": "なし（Promise を解決する）",
    "エラー": "例外は握りつぶさず onError に渡す。onError 自体が例外を投げても監視は止めない"
  }
  */
  async #tick(generation: number): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const entries = this.#pidsOf();
      if (!Array.isArray(entries)) {
        throw new TypeError("pidsOf: 配列を返してください");
      }
      const samples = await this.#measure(entries);

      // stop の後に終わった測定は通知に使わない
      if (generation !== this.#generation) return;

      const verdict = evaluateStageMemory(samples, this.#limits);
      if (verdict.ok) {
        this.#lastNotifiedKey = undefined;
        return;
      }

      // 同じ超過の組を繰り返し通知しないよう、段名の組で比べる
      const key = verdict.exceeded.map((item) => item.stage).join("\n");
      if (key === this.#lastNotifiedKey) return;
      this.#lastNotifiedKey = key;

      this.#onExceeded(verdict);
    } catch (error) {
      if (generation === this.#generation) {
        this.#report(error);
      }
    } finally {
      this.#busy = false;
    }
  }

  /*
  {
    "責務": "pid ごとの RSS を測り、段ごとの合計にまとめる",
    "処理": "全 pid を並列に sampleProcessRss で測る。null（測れない）の pid は合計に含めない。1つも測れなかった段は結果に入れない",
    "引数": "entries: 段と pid の組の配列",
    "戻り値": "段ごとの測定値の配列（stage と rss_bytes）",
    "補足": [
      "同じ段に複数の pid がある場合は RSS を足し合わせる"
    ]
  }
  */
  async #measure(
    entries: Array<{ stage: string; pid: number }>,
  ): Promise<StageMemorySample[]> {
    const rssList = await Promise.all(entries.map((entry) => sampleProcessRss(entry.pid)));

    const totals = new Map<string, number>();
    entries.forEach((entry, i) => {
      const rss = rssList[i] ?? null;
      // 測れなかった pid はその段の合計から外す
      if (rss === null) return;
      totals.set(entry.stage, (totals.get(entry.stage) ?? 0) + rss);
    });

    return [...totals].map(([stage, rss_bytes]) => ({ stage, rss_bytes }));
  }

  /*
  {
    "責務": "監視中の例外を onError へ渡す",
    "処理": "onError が指定されていれば渡す。onError 自体の例外は握りつぶし、監視を続ける",
    "引数": "error: 監視中に起きた例外",
    "戻り値": "なし"
  }
  */
  #report(error: unknown): void {
    if (this.#onError === undefined) return;
    try {
      this.#onError(error);
    } catch {
      // 通知先の失敗で監視を止めない
    }
  }
}
