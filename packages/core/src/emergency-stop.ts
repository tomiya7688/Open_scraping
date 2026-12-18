/*
{
  "責務": "グローバル非常停止の状態機械。外部I/Oを持たず、状態・記録・停止ハンドラ配送だけを扱う",
  "補足": "OS監視・プロセス終了・ブラウザ中断配送は未実装。onStopへ登録して外部から接続する"
}
*/

/*
{
  "責務": "非常停止の状態名",
  "補足": "armed=監視中 / stopping=停止処理中 / stopped=停止済み"
}
*/
export type EmergencyStopState = "armed" | "stopping" | "stopped";

/*
{
  "責務": "停止ハンドラ。停止元を受け取り中断を配送する",
  "引数": "source: 最初のtriggerの停止元",
  "戻り値": "なし（Promise可）"
}
*/
export type EmergencyStopHandler = (source: string) => void | Promise<void>;

/*
{
  "責務": "非常停止の現在状態の読み取り用スナップショット",
  "フィールド": "state, source(最初の停止元), triggered_at_ms(最初のtrigger時刻), handler_failures(失敗したハンドラの記録)"
}
*/
export interface EmergencyStopSnapshot {
  readonly state: EmergencyStopState;
  readonly source: string | null;
  readonly triggered_at_ms: number | null;
  readonly handler_failures: readonly { readonly index: number; readonly message: string }[];
}

/*
{
  "責務": "run投入(admit)の結果。拒否は例外でなく値で返す",
  "フィールド": "ok=true許可 / ok=false拒否(reason=emergency_stopped)"
}
*/
export type EmergencyAdmitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "emergency_stopped" };

/*
{
  "責務": "resetの結果",
  "フィールド": "ok=true復帰 / ok=false拒否(reason=confirmation_required|not_stopped)"
}
*/
export type EmergencyResetResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "confirmation_required" | "not_stopped" };

/*
{
  "責務": "非常停止の状態機械",
  "処理": "triggerで停止、admitで投入拒否、resetは利用者の明示確認が必要",
  "引数": "clock: 現在時刻(ms)を返す注入可能な関数",
  "副作用": "trigger時に登録済みハンドラを呼ぶ"
}
*/
export class EmergencyStop {
  private state: EmergencyStopState = "armed";
  private source: string | null = null;
  private triggeredAt: number | null = null;
  private failures: { index: number; message: string }[] = [];
  private handlers: EmergencyStopHandler[] = [];
  private inflight: Promise<EmergencyStopSnapshot> | null = null;

  constructor(private readonly clock: () => number = () => Date.now()) {}

  /*
  {
    "責務": "停止ハンドラを登録する",
    "引数": "handler: 停止時に呼ぶ関数",
    "戻り値": "登録解除関数"
  }
  */
  onStop(handler: EmergencyStopHandler): () => void {
    this.handlers.push(handler);
    return () => {
      this.handlers = this.handlers.filter((h) => h !== handler);
    };
  }

  /*
  {
    "責務": "非常停止を発火する（冪等）",
    "処理": "初回のみ状態をstoppingにして記録し、全ハンドラを隔離実行してstoppedにする。以後は同じ結果を返す",
    "引数": "source: 停止元(例 esc, mouse, monitor_lost)",
    "戻り値": "停止完了後のスナップショットのPromise"
  }
  */
  trigger(source: string): Promise<EmergencyStopSnapshot> {
    if (this.inflight) return this.inflight;
    this.state = "stopping";
    this.source = source;
    this.triggeredAt = this.clock();
    const handlers = [...this.handlers];
    this.inflight = (async () => {
      for (let index = 0; index < handlers.length; index++) {
        try {
          await handlers[index]!(source);
        } catch (error) {
          // 失敗は記録して他のハンドラを続行する
          this.failures.push({
            index,
            message: error instanceof Error ? error.message : String(error)
          });
        }
      }
      this.state = "stopped";
      return this.snapshot();
    })();
    return this.inflight;
  }

  /*
  {
    "責務": "新規run投入の可否を返す",
    "戻り値": "armedなら{ok:true}、それ以外は{ok:false,reason:'emergency_stopped'}"
  }
  */
  admit(): EmergencyAdmitResult {
    return this.state === "armed" ? { ok: true } : { ok: false, reason: "emergency_stopped" };
  }

  /*
  {
    "責務": "停止済みからarmedへ明示操作で戻す",
    "引数": "options.confirmedBy: 'user'のときのみ受理",
    "戻り値": "EmergencyResetResult"
  }
  */
  reset(options?: { readonly confirmedBy?: string }): EmergencyResetResult {
    if (options?.confirmedBy !== "user") return { ok: false, reason: "confirmation_required" };
    if (this.state !== "stopped") return { ok: false, reason: "not_stopped" };
    this.state = "armed";
    this.source = null;
    this.triggeredAt = null;
    this.failures = [];
    this.inflight = null;
    return { ok: true };
  }

  /*
  {
    "責務": "現在状態と停止記録を返す",
    "戻り値": "EmergencyStopSnapshot"
  }
  */
  snapshot(): EmergencyStopSnapshot {
    return {
      state: this.state,
      source: this.source,
      triggered_at_ms: this.triggeredAt,
      handler_failures: this.failures.map((f) => ({ ...f }))
    };
  }
}
