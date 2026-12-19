/*
{
  "責務": "有界FIFOキュー。容量を超える投入を拒否し、データ本体を無制限に蓄積しない",
  "処理": "内部配列に入った順で保持し、offerは空きがあれば末尾へ追加、takeは先頭から取り出す。待機や例外による通知は行わず、満杯・空の判断は呼び出し側に任せる",
  "補足": "同期の純粋な構造。非同期待機・バックプレッシャーの発動判断は呼び出し側（スケジューラ等）が行う。外部I/Oを持たない"
}
*/

/*
{
  "責務": "offerの結果を表す判別共用体",
  "フィールド": "ok=true なら受理済み / ok=false なら reason で拒否理由を示す（full=満杯）"
}
*/
export type BoundedOfferResult =
  | { ok: true }
  | { ok: false; reason: "full" };

/*
{
  "責務": "takeの結果を表す判別共用体",
  "フィールド": "ok=true なら value に取り出した要素 / ok=false なら reason=empty"
}
*/
export type BoundedTakeResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "empty" };

/*
{
  "責務": "有界FIFOキュー。容量を上限に要素を保持し、満杯時は要素を失わず拒否する",
  "フィールド": "capacity: 上限件数（読み取り専用）/ size: 現在の件数（読み取り専用）",
  "副作用": "offer/takeで内部の要素列を変更する",
  "エラー": "コンストラクタは capacity が1以上の整数でない場合 RangeError を投げる"
}
*/
export class BoundedQueue<T> {
  // 上限件数。生成後は変更しない
  readonly #capacity: number;
  // 要素を入った順に保持する内部配列
  readonly #items: T[] = [];

  /*
  {
    "責務": "有界キューを生成する",
    "処理": "capacity が1以上の整数であることを検証してから上限として保存する",
    "引数": "capacity: 上限件数（1以上の整数）",
    "戻り値": "生成されたキュー",
    "エラー": "capacity が0、負数、小数、NaN、Infinity の場合 RangeError"
  }
  */
  constructor(capacity: number) {
    // 不正な設定を黙って受け入れないため、整数かつ1以上であることを確認する
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(
        `capacity は1以上の整数である必要があります: ${String(capacity)}`,
      );
    }
    this.#capacity = capacity;
  }

  /*
  {
    "責務": "上限件数を返す",
    "戻り値": "生成時に指定された capacity"
  }
  */
  get capacity(): number {
    return this.#capacity;
  }

  /*
  {
    "責務": "現在の保持件数を返す",
    "戻り値": "0以上 capacity 以下の整数"
  }
  */
  get size(): number {
    return this.#items.length;
  }

  /*
  {
    "責務": "要素を末尾へ受理する",
    "処理": "空きがあれば末尾へ追加する。満杯なら要素に触れずに拒否する（例外にしない）",
    "引数": "item: 投入する要素",
    "戻り値": "受理時 { ok: true }、満杯時 { ok: false, reason: \"full\" }"
  }
  */
  offer(item: T): BoundedOfferResult {
    // 満杯なら入れずに拒否し、待つかどうかは呼び出し側が決める
    if (this.#items.length >= this.#capacity) {
      return { ok: false, reason: "full" };
    }
    this.#items.push(item);
    return { ok: true };
  }

  /*
  {
    "責務": "先頭の要素を取り出す",
    "処理": "先頭を配列から取り除いて返す。空なら何もしない",
    "引数": "なし",
    "戻り値": "取得時 { ok: true, value }、空の時 { ok: false, reason: \"empty\" }"
  }
  */
  take(): BoundedTakeResult<T> {
    // 空のときは取り出す要素がないことを明示する
    if (this.#items.length === 0) {
      return { ok: false, reason: "empty" };
    }
    // 先頭から取り出すことで投入順（FIFO）を保つ
    const value = this.#items.shift() as T;
    return { ok: true, value };
  }
}
