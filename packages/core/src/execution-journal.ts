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
    "責務": "検証済みイベント列からジャーナルを復元する",
    "処理": "順序を検証し、正しければ内部列へそのまま取り込む(時刻・連番は保存値を保つ)",
    "引数": "events=イベント列 / now=時刻関数",
    "戻り値": "成功時はジャーナル、不正なら拒否の値"
  }
  */
  static fromEvents(events: readonly JournalEvent[], now: () => number = Date.now): JournalResult<ExecutionJournal> {
    const rebuilt = rebuildJournalState(events);
    if (!rebuilt.ok) return rebuilt;
    const journal = new ExecutionJournal(now);
    journal.#events.push(...events);
    return { ok: true, value: journal };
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

/*
{
  "責務": "JSON Lines 復元の結果",
  "フィールド": "events=復元したイベント / truncated=途中で切れた最後の行を捨てたか"
}
*/
export type JournalParseResult =
  | { ok: true; events: JournalEvent[]; truncated: boolean }
  | { ok: false; reason: "corrupt_line"; line: number };

/*
{
  "責務": "イベント列を JSON Lines 文字列へ直列化する純粋関数",
  "処理": "1イベントを1行のJSONにし、各行を改行で終える(ファイル I/O は呼出し側)",
  "引数": "events=イベント列",
  "戻り値": "JSON Lines 文字列(空列なら空文字)"
}
*/
export function serializeJournal(events: readonly JournalEvent[]): string {
  return events.map((e) => `${JSON.stringify(e)}\n`).join("");
}

/*
{
  "責務": "1行がイベントの形か判定する",
  "引数": "v=パース済みの値",
  "戻り値": "イベントなら true"
}
*/
function isJournalEvent(v: unknown): v is JournalEvent {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return Number.isInteger(o.seq) && typeof o.node_id === "string" && typeof o.at === "number"
    && (o.kind === "started" || o.kind === "completed" || o.kind === "failed");
}

/*
{
  "責務": "JSON Lines 文字列からイベント列を復元する純粋関数",
  "処理": "改行で終わらない最後の行が壊れていれば書込み途中の停止として捨てる。途中の行の破損は拒否する",
  "引数": "text=JSON Lines 文字列",
  "戻り値": "成功時はイベント列と切捨て有無、途中行が破損なら行番号(1始まり)付きの拒否"
}
*/
export function parseJournal(text: string): JournalParseResult {
  const lines = text.split("\n");
  const tail = lines.pop() ?? "";
  const events: JournalEvent[] = [];
  const read = (line: string): JournalEvent | null => {
    try {
      const v: unknown = JSON.parse(line);
      return isJournalEvent(v) ? v : null;
    } catch {
      return null;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const e = read(lines[i]!);
    if (!e) return { ok: false, reason: "corrupt_line", line: i + 1 };
    events.push(e);
  }
  if (tail === "") return { ok: true, events, truncated: false };
  const last = read(tail);
  if (last) events.push(last);
  return { ok: true, events, truncated: last === null };
}
