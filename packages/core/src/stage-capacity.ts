/*
{
  "責務": "パイプラインの段名の一覧（検証の必須集合）",
  "補足": "Discovery・Fetch・Store・Export の4段"
}
*/
export const STAGE_NAMES = ["Discovery", "Fetch", "Store", "Export"] as const;

/*
{
  "責務": "1段分の容量・メモリ上限・待機時間の設定",
  "フィールド": "stage: 段名 / capacity: 1〜100000 / max_memory_bytes: 1MiB〜16GiB / wait_timeout_ms: 1〜3600000"
}
*/
export interface StageCapacityEntry {
  stage: string;
  capacity: number;
  max_memory_bytes: number;
  wait_timeout_ms: number;
}

/*
{
  "責務": "段容量設定の検証結果",
  "フィールド": "ok=true なら正規化済み設定（STAGE_NAMES順） / ok=false なら理由（段名と項目を含む）"
}
*/
export type StageCapacityResult =
  | { ok: true; value: StageCapacityEntry[] }
  | { ok: false; reason: string };

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

const RANGES: Array<[keyof Omit<StageCapacityEntry, "stage">, number, number]> = [
  ["capacity", 1, 100000],
  ["max_memory_bytes", MIB, 16 * GIB],
  ["wait_timeout_ms", 1, 3600000],
];

/*
{
  "責務": "段ごとの容量・メモリ上限・待機時間の設定を検証し正規化する",
  "処理": "配列であること、各要素がオブジェクトで段名が文字列であること(getter の例外も拒否)、各段の名前が既知かつ重複なし、4段すべて存在、各項目が範囲内の整数であることを確認し、STAGE_NAMES順に並べて返す",
  "引数": "config: 段設定の配列（不明な値）",
  "戻り値": "StageCapacityResult",
  "エラー": "投げずに ok=false の理由で返す"
}
*/
export function validateStageCapacity(config: unknown): StageCapacityResult {
  if (!Array.isArray(config)) {
    return { ok: false, reason: "config: 配列ではありません" };
  }
  const found = new Map<string, StageCapacityEntry>();
  for (const raw of config) {
    if (typeof raw !== "object" || raw === null) {
      return { ok: false, reason: "要素: オブジェクトではありません" };
    }
    let stage: unknown;
    try {
      stage = (raw as { stage?: unknown }).stage;
    } catch {
      return { ok: false, reason: "stage: 読み取れません" };
    }
    if (typeof stage !== "string" || !(STAGE_NAMES as readonly string[]).includes(stage)) {
      return { ok: false, reason: `${typeof stage === "string" ? stage : typeof stage}: 未知の段名です` };
    }
    if (found.has(stage)) {
      return { ok: false, reason: `${stage}: 段名が重複しています` };
    }
    const obj = raw as Record<string, unknown>;
    const entry: StageCapacityEntry = { stage, capacity: 0, max_memory_bytes: 0, wait_timeout_ms: 0 };
    for (const [key, min, max] of RANGES) {
      let v: unknown;
      try {
        v = obj[key];
      } catch {
        return { ok: false, reason: `${stage}.${key}: 読み取れません` };
      }
      if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
        return { ok: false, reason: `${stage}.${key}: ${min}〜${max} の整数が必要です` };
      }
      entry[key] = v;
    }
    found.set(stage, entry);
  }
  const value: StageCapacityEntry[] = [];
  for (const name of STAGE_NAMES) {
    const e = found.get(name);
    if (!e) return { ok: false, reason: `${name}: 段の設定がありません` };
    value.push(e);
  }
  return { ok: true, value };
}
