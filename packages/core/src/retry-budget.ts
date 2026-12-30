import type { JournalEvent } from "./execution-journal.js";

/*
{
  "責務": "再開時に引き継ぐ試行記録の結果種別を表す",
  "値": "requested: 開始したが結果が記録されていない / succeeded: 成功 / failed: 失敗",
  "補足": "I/O を行わない純粋な型"
}
*/
export type RetryAttemptOutcome = "requested" | "succeeded" | "failed";

/*
{
  "責務": "1回の再試行の試行記録を表す",
  "フィールド": "key: 取得先などの識別子（文字列） / attempt: 何回目の試行か（1以上の整数） / at: その試行を開始した時刻（ミリ秒の有限な数） / outcome: 試行の結果種別",
  "補足": "requested は未確定であり、成功として扱わない"
}
*/
export type RetryAttemptRecord = {
  key: string;
  attempt: number;
  at: number;
  outcome: RetryAttemptOutcome;
};

/*
{
  "責務": "key ごとに集計した再試行予算の状態を表す",
  "フィールド": "key: 識別子 / attemptsUsed: その key で使った試行数（requested・failed・succeeded をすべて数える） / lastAttemptAt: 最後の試行の開始時刻（ミリ秒）、試行が無ければ null / inDoubt: requested の記録が1つでもあるか / succeeded: succeeded の記録があるか",
  "補足": "戻り値の要素として使う"
}
*/
export type RetryBudgetState = {
  key: string;
  attemptsUsed: number;
  lastAttemptAt: number | null;
  inDoubt: boolean;
  succeeded: boolean;
};

/*
{
  "責務": "試行記録1件が正しい形であることを確認する",
  "処理": "オブジェクトであること、key が文字列、attempt が整数で1以上、at が有限な数、outcome が3種のいずれかを確認する。不正なら例外を投げ、正しければ検証済みの記録を返す",
  "引数": "value: 検査対象の値 / where: エラー表示用の場所名（例: records[0]）",
  "戻り値": "検証済みの RetryAttemptRecord",
  "エラー": "型が不正な場合 TypeError、attempt が1未満の場合 RangeError を投げる"
}
*/
function readAttemptRecord(value: unknown, where: string): RetryAttemptRecord {
  if (typeof value !== "object" || value === null) {
    throw new TypeError(`${where}: オブジェクトが必要です`);
  }
  const item = value as { key?: unknown; attempt?: unknown; at?: unknown; outcome?: unknown };
  if (typeof item.key !== "string") {
    throw new TypeError(`${where}.key: 文字列が必要です`);
  }
  if (typeof item.attempt !== "number" || !Number.isInteger(item.attempt)) {
    throw new TypeError(`${where}.attempt: 整数が必要です`);
  }
  if (item.attempt < 1) {
    throw new RangeError(`${where}.attempt: 1以上が必要です`);
  }
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) {
    throw new TypeError(`${where}.at: 有限な数が必要です`);
  }
  if (item.outcome !== "requested" && item.outcome !== "succeeded" && item.outcome !== "failed") {
    throw new TypeError(`${where}.outcome: requested・succeeded・failed のいずれかが必要です`);
  }
  return { key: item.key, attempt: item.attempt, at: item.at, outcome: item.outcome };
}

/*
{
  "責務": "再開時に持ち越す再試行予算を key ごとに集計する",
  "処理": "records を先頭から検証し、key の出現順に集計する。試行数は outcome によらずすべて数える。requested があれば inDoubt を true にする（成功とはみなさない）。succeeded があれば succeeded を true にし、後から別の結果が来ても消さない。lastAttemptAt は同じ key の at の最大値とする。I/O と時刻取得は行わない",
  "引数": "records: 試行記録の配列（読み取り専用）",
  "戻り値": "key の出現順に並んだ RetryBudgetState の配列。records が空なら空配列",
  "エラー": "records が配列でない場合、または要素が不正な場合は例外を投げる（TypeError・RangeError）",
  "補足": "requested を無かったことにしないため、再開後も同じ試行を二重に数えない"
}
*/
export function carryOverRetryBudget(records: readonly RetryAttemptRecord[]): RetryBudgetState[] {
  if (!Array.isArray(records)) {
    throw new TypeError("records: 配列が必要です");
  }

  // key ごとの集計を出現順に保つため、Map の挿入順を利用する
  const byKey = new Map<string, RetryBudgetState>();
  for (let i = 0; i < records.length; i++) {
    const record = readAttemptRecord(records[i], `records[${i}]`);
    let state = byKey.get(record.key);
    if (state === undefined) {
      state = {
        key: record.key,
        attemptsUsed: 0,
        lastAttemptAt: null,
        inDoubt: false,
        succeeded: false,
      };
      byKey.set(record.key, state);
    }

    // すべての試行を数える（requested も二重計上防止のため数える）
    state.attemptsUsed += 1;
    if (state.lastAttemptAt === null || record.at > state.lastAttemptAt) {
      state.lastAttemptAt = record.at;
    }
    if (record.outcome === "requested") {
      // 未確定であり、成功としては扱わない
      state.inDoubt = true;
    } else if (record.outcome === "succeeded") {
      // 一度成功したら、後続の記録があっても成功は消さない
      state.succeeded = true;
    }
  }

  return Array.from(byKey.values());
}

/*
{
  "責務": "再開後にその key で再試行してよいかを判定する",
  "処理": "maxAttempts が1以上の整数であることを確認する。次に、succeeded が true なら false、attemptsUsed が maxAttempts 以上なら false、それ以外は true を返す。inDoubt だけでは止めない（未確定は上限内なら再試行対象）",
  "引数": "state: 判定対象の RetryBudgetState / maxAttempts: 試行の上限（1以上の整数）",
  "戻り値": "再試行してよければ true、そうでなければ false",
  "エラー": "maxAttempts が整数でない、または1未満の場合 RangeError を投げる",
  "補足": "I/O と時刻取得は行わない純粋関数"
}
*/
export function mayRetryAfterResume(state: RetryBudgetState, maxAttempts: number): boolean {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts: 1以上の整数が必要です");
  }
  if (state.succeeded) {
    return false;
  }
  if (state.attemptsUsed >= maxAttempts) {
    return false;
  }
  return true;
}

/*
{
  "責務": "ジャーナルから再試行の試行記録を再構成する",
  "処理": "入力を検証し、node_id ごとに seq の昇順で読む。started を1回の試行として数え（attempt は1始まり）、直後の同じ node_id の completed は succeeded、failed は failed とする。結果が来ないまま次の started に進んだ試行、または入力の終わりまで結果が無い試行は requested とする。completed と failed は対応する started の outcome を決めるためだけに使い、単独の記録は作らない。I/O と時刻取得は行わない",
  "引数": "events: ジャーナルイベントの配列（読み取り専用）",
  "戻り値": "started の seq の昇順に並んだ RetryAttemptRecord の配列。events が空なら空配列",
  "エラー": "events が配列でない場合、要素がオブジェクトでない場合、要素の kind が started・completed・failed 以外の場合は TypeError を投げる",
  "補足": "parseJournal で kind は検査済みだが、ここでも念のため検査する。key は node_id をそのまま使う"
}
*/
export function retryRecordsFromJournal(events: readonly JournalEvent[]): RetryAttemptRecord[] {
  if (!Array.isArray(events)) {
    throw new TypeError("events: 配列が必要です");
  }

  // 不正な要素を無視しないため、読み取る前に全要素の種類を検査する
  for (let i = 0; i < events.length; i++) {
    const item: unknown = events[i];
    if (typeof item !== "object" || item === null) {
      throw new TypeError(`events[${i}]: オブジェクトが必要です`);
    }
    const kind = (item as { kind?: unknown }).kind;
    if (kind !== "started" && kind !== "completed" && kind !== "failed") {
      throw new TypeError(`events[${i}].kind: started・completed・failed のいずれかが必要です`);
    }
  }

  // node_id ごとに seq の昇順で読むため、入力の順序に依らず並べ替えた複製を使う
  const ordered = [...events].sort((a, b) => a.seq - b.seq);

  // node_id ごとの開始回数と、結果を待っている試行を保持する
  const startedCount = new Map<string, number>();
  const awaiting = new Map<string, RetryAttemptRecord>();
  // ordered が seq 昇順なので、追加順がそのまま started の seq 順の出力順になる
  const records: RetryAttemptRecord[] = [];

  for (const event of ordered) {
    const id = event.node_id;
    if (event.kind === "started") {
      // 前の試行に結果が来ないまま開始が続いた場合、前の試行は requested のまま残す
      const attempt = (startedCount.get(id) ?? 0) + 1;
      startedCount.set(id, attempt);
      const record: RetryAttemptRecord = { key: id, attempt, at: event.at, outcome: "requested" };
      records.push(record);
      awaiting.set(id, record);
      continue;
    }

    // completed と failed は、待機中の試行の結果を決めるためだけに使う（単独の記録は作らない）
    const pending = awaiting.get(id);
    if (pending === undefined) {
      continue;
    }
    pending.outcome = event.kind === "completed" ? "succeeded" : "failed";
    awaiting.delete(id);
  }

  return records;
}
