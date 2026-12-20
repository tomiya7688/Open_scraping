import { appendFile, readFile } from "node:fs/promises";
import { parseJournal, serializeJournal } from "@open-scraping/core";
import type { JournalEvent, JournalParseResult } from "@open-scraping/core";

/*
{
  "責務": "実行ジャーナルのイベントを1行、ファイルへ追記する",
  "処理": "serializeJournal で1行(改行終端)にし、appendFile で末尾へ足す。既存の行は書き換えない",
  "引数": "filePath=ジャーナルファイルのパス / event=追記するイベント",
  "戻り値": "追記完了で解決する Promise",
  "副作用": "ファイルが無ければ作成し、末尾へ追記する",
  "エラー": "書込み失敗時は fs の例外をそのまま投げる"
}
*/
export async function appendJournalEvent(filePath: string, event: JournalEvent): Promise<void> {
  await appendFile(filePath, serializeJournal([event]), "utf8");
}

/*
{
  "責務": "ジャーナルファイルを読み、イベント列へ復元する",
  "処理": "ファイルが無ければ空文字として扱い、parseJournal へ渡す。切れた最終行は truncated で返る",
  "引数": "filePath=ジャーナルファイルのパス",
  "戻り値": "parseJournal の結果。途中行の破損は corrupt_line の拒否",
  "副作用": "ファイルを読むのみ",
  "エラー": "ファイルが無い場合以外の読込み失敗は fs の例外をそのまま投げる"
}
*/
export async function loadJournalFile(filePath: string): Promise<JournalParseResult> {
  let text = "";
  try {
    text = await readFile(filePath, "utf8");
  } catch (err) {
    // ファイルが無い場合だけ空のジャーナルとして扱う
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  return parseJournal(text);
}
