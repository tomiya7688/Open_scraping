/*
{
  "責務": "段ごとの実メモリ(RSS)の測定値を表す",
  "フィールド": "stage: 段名（空でない文字列） / rss_bytes: 測定したRSS（バイト、0以上の有限数）",
  "補足": "I/O を行わない純粋なデータ型"
}
*/
export type StageMemorySample = { stage: string; rss_bytes: number };

/*
{
  "責務": "段ごとのメモリ上限を表す",
  "フィールド": "stage: 段名（空でない文字列） / max_memory_bytes: 上限（バイト、0以上の有限数）",
  "補足": "上限ちょうどの値は超過とみなさない"
}
*/
export type StageMemoryLimit = { stage: string; max_memory_bytes: number };

/*
{
  "責務": "段メモリ判定の結果を表す",
  "フィールド": "ok=true なら超過なし / ok=false なら exceeded に超過した段（limits の順）を入れる",
  "補足": "入力不正は戻り値ではなく例外で示す"
}
*/
export type StageMemoryVerdict =
  | { ok: true }
  | { ok: false; exceeded: Array<{ stage: string; rss_bytes: number; max_memory_bytes: number }> };

/*
{
  "責務": "値が空でない文字列の段名であることを確認する",
  "処理": "string かつ長さ1以上であれば段名として返し、それ以外は TypeError を投げる",
  "引数": "value: 検査対象の値 / where: エラー表示用の場所名",
  "戻り値": "検証済みの段名（string）",
  "エラー": "不正な場合 TypeError を投げる"
}
*/
function readStageName(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${where}.stage: 空でない文字列が必要です`);
  }
  return value;
}

/*
{
  "責務": "値が0以上の有限な数であることを確認する",
  "処理": "number・有限・0以上のいずれかを満たさなければ RangeError か TypeError を投げ、満たせばそのまま返す",
  "引数": "value: 検査対象の値 / where: エラー表示用の場所名（例: samples[0].rss_bytes）",
  "戻り値": "検証済みの数値（number）",
  "エラー": "数値でない・有限でない場合 TypeError、負の場合 RangeError を投げる"
}
*/
function readBytes(value: unknown, where: string): number {
  if (typeof value !== "number") {
    throw new TypeError(`${where}: 数値が必要です`);
  }
  if (!Number.isFinite(value)) {
    throw new TypeError(`${where}: 有限な数が必要です`);
  }
  if (value < 0) {
    throw new RangeError(`${where}: 0以上が必要です`);
  }
  return value;
}

/*
{
  "責務": "配列に穴（存在しないインデックス）が無いことを確認する",
  "処理": "0 から length-1 までの各インデックスについて存在を確認し、穴が1つでもあれば TypeError を投げる。要素の中身は読まない",
  "引数": "value: 検査対象の配列 / where: エラー表示用の場所名（例: samples）",
  "戻り値": "なし（穴が無ければ何もしない）",
  "エラー": "穴がある場合 TypeError を投げる",
  "補足": "forEach は穴を読み飛ばすため、要素を読む前にこの検査で止める"
}
*/
function assertNoHoles(value: unknown[], where: string): void {
  // 穴の有無だけを見る（要素の値は読まない）
  for (let i = 0; i < value.length; i++) {
    if (!(i in value)) {
      throw new TypeError(`${where}[${i}]: 穴のない配列が必要です`);
    }
  }
}

/*
{
  "責務": "段ごとの実メモリを上限と照合し、超過した段を返す",
  "処理": "samples と limits が配列であることと各要素を検証する（段名は空でない文字列、段名の重複なし、数値は0以上の有限数）。次に limits にある段だけを対象に、測定値が上限を超えた段（rss_bytes > max_memory_bytes）を集める。samples に無い段は超過扱いにしない。I/O は行わない",
  "引数": "samples: 段ごとの測定値の配列 / limits: 段ごとのメモリ上限の配列",
  "戻り値": "超過がなければ { ok: true }、あれば { ok: false, exceeded } （exceeded は limits の順）",
  "エラー": "入力が不正な場合は例外を投げる（配列でない・段名が空・数値が有限でない・負の値・段名の重複）。戻り値で不正を表さない",
  "補足": "同じ値（rss_bytes === max_memory_bytes）は超過にしない"
}
*/
export function evaluateStageMemory(
  samples: StageMemorySample[],
  limits: StageMemoryLimit[],
): StageMemoryVerdict {
  if (!Array.isArray(samples)) {
    throw new TypeError("samples: 配列が必要です");
  }
  if (!Array.isArray(limits)) {
    throw new TypeError("limits: 配列が必要です");
  }
  // 要素を読む前に穴あき配列を弾く（forEach は穴を読み飛ばすため）
  assertNoHoles(samples, "samples");
  assertNoHoles(limits, "limits");

  // 測定値を段名で引けるように整理し、重複と不正値を弾く
  const rssByStage = new Map<string, number>();
  samples.forEach((raw, i) => {
    const item = raw as unknown;
    if (typeof item !== "object" || item === null) {
      throw new TypeError(`samples[${i}]: オブジェクトが必要です`);
    }
    const stage = readStageName((item as { stage?: unknown }).stage, `samples[${i}]`);
    const rss = readBytes((item as { rss_bytes?: unknown }).rss_bytes, `samples[${i}].rss_bytes`);
    if (rssByStage.has(stage)) {
      throw new RangeError(`samples[${i}]: 段 ${stage} が重複しています`);
    }
    rssByStage.set(stage, rss);
  });

  // 上限も同様に検証し、段名の重複を弾く
  const seenLimitStages = new Set<string>();
  const checked: Array<{ stage: string; max_memory_bytes: number }> = [];
  limits.forEach((raw, i) => {
    const item = raw as unknown;
    if (typeof item !== "object" || item === null) {
      throw new TypeError(`limits[${i}]: オブジェクトが必要です`);
    }
    const stage = readStageName((item as { stage?: unknown }).stage, `limits[${i}]`);
    const max = readBytes(
      (item as { max_memory_bytes?: unknown }).max_memory_bytes,
      `limits[${i}].max_memory_bytes`,
    );
    if (seenLimitStages.has(stage)) {
      throw new RangeError(`limits[${i}]: 段 ${stage} が重複しています`);
    }
    seenLimitStages.add(stage);
    checked.push({ stage, max_memory_bytes: max });
  });

  // 上限がある段のうち、測定値があり上限を超えたものだけを集める
  const exceeded: Array<{ stage: string; rss_bytes: number; max_memory_bytes: number }> = [];
  for (const limit of checked) {
    const rss = rssByStage.get(limit.stage);
    if (rss !== undefined && rss > limit.max_memory_bytes) {
      exceeded.push({ stage: limit.stage, rss_bytes: rss, max_memory_bytes: limit.max_memory_bytes });
    }
  }

  return exceeded.length === 0 ? { ok: true } : { ok: false, exceeded };
}
