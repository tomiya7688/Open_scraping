import type { EmergencyStop } from "./emergency-stop.js";

/*
{
  "責務": "監視の生存確認(ウォッチドッグ)。監視が途絶えたら非常停止を発動する",
  "補足": "外部タイマーは持たない。check()を呼んだ側が時刻を進める"
}
*/

/*
{
  "責務": "ウォッチドッグの設定",
  "フィールド": "timeoutMs(この時間以上heartbeatが無ければ監視喪失), clock(現在時刻msを返す注入可能な時計)"
}
*/
export interface EmergencyStopWatchdogOptions {
  readonly timeoutMs: number;
  readonly clock?: { now(): number };
}

/*
{
  "責務": "check()の結果",
  "フィールド": "alive(監視が生きているか), tripped(停止を発動済みか。一度trueになると戻らない)"
}
*/
export interface EmergencyStopWatchdogResult {
  readonly alive: boolean;
  readonly tripped: boolean;
}

/*
{
  "責務": "監視途絶を検知して非常停止(monitor_lost)を発動するウォッチドッグ",
  "処理": "heartbeatで最終生存時刻を更新し、checkで経過がtimeoutMs以上なら停止を発動する。生成時刻を最初の生存時刻とみなし、起動直後はtimeoutMsの猶予を与える",
  "引数": "stop: 発動対象のEmergencyStop, options: EmergencyStopWatchdogOptions",
  "副作用": "trip時にstop.trigger('monitor_lost')を呼ぶ。復旧はEmergencyStop.resetの利用者確認に従い、自動復旧はしない"
}
*/
export class EmergencyStopWatchdog {
  private readonly clock: { now(): number };
  private lastBeat: number;
  private tripped = false;

  constructor(
    private readonly stop: EmergencyStop,
    private readonly options: EmergencyStopWatchdogOptions
  ) {
    this.clock = options.clock ?? { now: () => Date.now() };
    // 起動直後の猶予: 生成時刻を最初の生存時刻とする
    this.lastBeat = this.clock.now();
  }

  /*
  {
    "責務": "監視が生きていることを記録する",
    "処理": "最終生存時刻を現在時刻に更新する。trip済みでも状態は復旧しない",
    "戻り値": "なし"
  }
  */
  heartbeat(): void {
    this.lastBeat = this.clock.now();
  }

  /*
  {
    "責務": "監視途絶を判定し、必要なら非常停止を発動する",
    "処理": "経過がtimeoutMs以上なら初回のみtrigger('monitor_lost')を呼ぶ。trip済みは常にalive:false",
    "戻り値": "EmergencyStopWatchdogResult"
  }
  */
  check(): EmergencyStopWatchdogResult {
    if (this.tripped) return { alive: false, tripped: true };
    const elapsed = this.clock.now() - this.lastBeat;
    if (elapsed >= this.options.timeoutMs) {
      this.tripped = true;
      // 停止完了は待たない(triggerは冪等で例外を投げない)
      void this.stop.trigger("monitor_lost");
      return { alive: false, tripped: true };
    }
    return { alive: true, tripped: false };
  }
}
