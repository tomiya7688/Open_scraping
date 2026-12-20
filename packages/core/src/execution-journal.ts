/*
{
  "責務": "ジャーナルイベントの種類",
  "フィールド": "started=ノード開始 / completed=ノード完了(出力付き) / failed=ノード失敗"
}
*/
export type JournalEventKind = "started" | "completed" | "failed";

/*
{
  "責務": "追記専用ジャーナルの1イベント",
  "フィールド": "seq=連番(1始まり) / kind=種類 / node_id=ノードID / at=時刻(ms) / output=完了時の出力"
}
*/
export interface JournalEvent {
  readonly seq: number;
  readonly kind: JournalEventKind;
  readonly node_id: string;
  readonly at: number;
  readonly output?: unknown;
}

/*
{
  "責務": "ジャーナル操作の結果を表す判別共用体",
  "フィールド": "ok=false の reason は不正な順序の理由"
}
*/
export type JournalResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not_started" | "already_started" | "already_finished" | "bad_sequence"; node_id: string };

/*
{
  "責務": "ジャーナルから再構成した状態",
  "フィールド": "completed=完了済みノードの出力 / running=開始済み未完了 / failed=失敗ノード"
}
*/
export interface JournalState {
  readonly completed: ReadonlyMap<string, unknown>;
  readonly running: ReadonlySet<string>;
  readonly failed: ReadonlySet<string>;
}

/*
{
  "責務": "1イベントを状態へ適用して順序を検証する",
  "処理": "開始済みでないノードの完了・失敗、二重開始、終了後の記録を拒否する",
  "引数": "state=変更可能な作業状態 / e=イベント",
  "戻り値": "成功時 null、拒否時は理由"
}
*/
function applyEvent(
  completed: Map<string, unknown>, running: Set<string>, failed: Set<string>, e: JournalEvent
): "not_started" | "already_started" | "already_finished" | null {
  const id = e.node_id;
  if (e.kind === "started") {
    if (completed.has(id) || failed.has(id)) return "already_finished";
    if (running.has(id)) return "already_started";
    running.add(id);
    return null;
  }
  if (completed.has(id) || failed.has(id)) return "already_finished";
  if (!running.has(id)) return "not_started";
  running.delete(id);
  if (e.kind === "completed") completed.set(id, e.output);
  else failed.add(id);
  return null;
}

/*
{
  "責務": "追記専用の実行ジャーナル",
  "処理": "append で連番付与と順序検証を行い、拒否時は何も記録しない",
  "引数": "now=時刻関数(注入可能、既定 Date.now)"
}
*/
export class ExecutionJournal {
  readonly #events: JournalEvent[] = [];
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /*
  {
    "責務": "イベントを追記する",
    "引数": "kind=種類 / node_id=ノードID / output=完了時の出力",
    "戻り値": "成功時は記録したイベント、不正な順序なら拒否の値",
    "副作用": "成功時のみ内部列へ追加"
  }
  */
  append(kind: JournalEventKind, node_id: string, output?: unknown): JournalResult<JournalEvent> {
    const event: JournalEvent = kind === "completed"
      ? { seq: this.#events.length + 1, kind, node_id, at: this.#now(), output }
      : { seq: this.#events.length + 1, kind, node_id, at: this.#now() };
    const rebuilt = rebuildJournalState([...this.#events, event]);
    if (!rebuilt.ok) return rebuilt;
    this.#events.push(event);
    return { ok: true, value: event };
  }

  /*
  {
    "責務": "完了済みノードのイベントだけを残して連番を振り直す",
    "処理": "開始のみ・失敗ノードの履歴を捨て、再開時に開始を再記録できるようにする",
    "戻り値": "なし",
    "副作用": "内部列を置換"
  }
  */
  rewindToCompleted(): void {
    const rebuilt = rebuildJournalState(this.#events);
    if (!rebuilt.ok) return;
    const kept = this.#events
      .filter((e) => rebuilt.value.completed.has(e.node_id))
      .map((e, i) => ({ ...e, seq: i + 1 }));
    this.#events.length = 0;
    this.#events.push(...kept);
  }

  /*
  {
    "責務": "記録済みイベントのコピーを返す",
    "戻り値": "イベント配列(読み取り専用)"
  }
  */
  snapshot(): readonly JournalEvent[] {
    return [...this.#events];
  }
}

/*
{
  "責務": "イベント列から状態を再構成する純粋関数",
  "処理": "連番が1から連続することと順序を検証して畳み込む",
  "引数": "events=イベント列",
  "戻り値": "成功時は状態、不正なら拒否の値"
}
*/
export function rebuildJournalState(events: readonly JournalEvent[]): JournalResult<JournalState> {
  const completed = new Map<string, unknown>();
  const running = new Set<string>();
  const failed = new Set<string>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.seq !== i + 1) return { ok: false, reason: "bad_sequence", node_id: e.node_id };
    const reason = applyEvent(completed, running, failed, e);
    if (reason) return { ok: false, reason, node_id: e.node_id };
  }
  return { ok: true, value: { completed, running, failed } };
}

/*
{
  "責務": "再開計画(復元する出力と再実行対象)",
  "フィールド": "restored=完了済みノードの出力 / pending=未完了ノードID(計画順)"
}
*/
export interface ResumePlan {
  readonly restored: ReadonlyMap<string, unknown>;
  readonly pending: readonly string[];
}

/*
{
  "責務": "停止後の再開対象を判定する純粋関数",
  "処理": "完了済みは出力を復元し、それ以外(開始のみ・失敗・未着手)を未完了として返す",
  "引数": "events=ジャーナル / nodeIds=計画上のノードID(実行順)",
  "戻り値": "成功時は再開計画、ジャーナルが不正または計画外ノードを含めば拒否の値"
}
*/
export function planResume(events: readonly JournalEvent[], nodeIds: readonly string[]): JournalResult<ResumePlan> {
  const rebuilt = rebuildJournalState(events);
  if (!rebuilt.ok) return rebuilt;
  const known = new Set(nodeIds);
  for (const e of events) {
    if (!known.has(e.node_id)) return { ok: false, reason: "not_started", node_id: e.node_id };
  }
  const { completed } = rebuilt.value;
  return { ok: true, value: { restored: completed, pending: nodeIds.filter((id) => !completed.has(id)) } };
}
