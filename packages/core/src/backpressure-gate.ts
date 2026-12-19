/*
{
  "責務": "非同期のバックプレッシャー待機ゲート。同時実行数を limit 以下に保ち、超過分をFIFOで待たせる",
  "処理": "acquireは空きがあれば即時に解決し、満杯なら待機キューへ入る。releaseは先頭の待機者へ枠を直接渡す。タイマー・外部ライブラリは使わない",
  "補足": "同期の有界キュー（BoundedQueue）とは独立。release関数は冪等"
}
*/

/*
{
  "責務": "同時実行数の上限を守る非同期ゲート",
  "フィールド": "limit=同時保持数の上限 / active=現在保持中の件数 / waiters=待機者のFIFO",
  "副作用": "なし（メモリ上の状態のみ）",
  "エラー": "limit が1以上の整数でなければ RangeError"
}
*/
export class BackpressureGate {
  private readonly limit: number;
  private active = 0;
  private readonly waiters: Array<(release: () => void) => void> = [];

  /*
  {
    "責務": "上限を検証してゲートを作る",
    "引数": "limit: 1以上の整数",
    "エラー": "不正な limit は RangeError"
  }
  */
  constructor(limit: number) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError("limit は1以上の整数である必要があります");
    }
    this.limit = limit;
  }

  /*
  {
    "責務": "現在保持中の件数を返す",
    "戻り値": "inFlight件数"
  }
  */
  get inFlight(): number {
    return this.active;
  }

  /*
  {
    "責務": "待機中の件数を返す",
    "戻り値": "待機者数"
  }
  */
  get waiting(): number {
    return this.waiters.length;
  }

  /*
  {
    "責務": "枠を1つ取得する",
    "処理": "空きがあれば即座に解決。満杯ならFIFOの待機キューに入り、解放時に先頭から順に枠を受け取る",
    "戻り値": "枠を返す冪等な release 関数を解決値とするPromise"
  }
  */
  acquire(): Promise<() => void> {
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve(this.makeRelease());
    }
    return new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }

  /*
  {
    "責務": "冪等な release 関数を生成する",
    "処理": "初回のみ有効。待機者がいれば枠を直接渡し（active不変）、いなければ active を減らす",
    "戻り値": "release 関数"
  }
  */
  private makeRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) {
        next(this.makeRelease());
      } else {
        this.active -= 1;
      }
    };
  }
}
