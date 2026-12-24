#!/usr/bin/env node
// 配布前の安全受入ゲート。安全に関する試験が揃っているかを確かめる（試験そのものは実行しない）。
// 試験の実行は npm test が行う。標準ライブラリのみ、Node 22 で動く。

import { readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// リポジトリのルートは、このスクリプトの場所から相対で求める（cwd に依らない）
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 敵対的試験の対象とする部品の試験ファイルのパターン
const COMPONENT_ADVERSARIAL = /^components\/([^/]+)\/test\/adversarial\.test\.mjs$/;

// パッケージ毎に必要な敵対的試験ファイルのパターン
const PACKAGE_ADVERSARIAL = [
  { label: 'packages/host', pattern: /^packages\/host\/test\/adversarial-[^/]+\.test\.mjs$/ },
  { label: 'packages/core', pattern: /^packages\/core\/test\/adversarial-[^/]+\.test\.mjs$/ },
];

// 存在必須の安全文書
const REQUIRED_DOCS = ['docs/security-isolation.md', 'docs/emergency-stop.md'];

// 1つの検査結果を作る。ok は真偽値、message は表示する理由の文字列
// {
//   "責務": "検査結果を表示用の形にまとめる",
//   "処理": ["検査名・判定・理由を束ねて返す"],
//   "引数": {"name": "検査名", "ok": "判定", "message": "理由"},
//   "戻り値": {"result": "検査結果オブジェクト"},
//   "エラー": "なし"
// }
function makeResult(name, ok, message) {
  // 検査結果を1件分の形にする
  return { name, ok, message };
}

// 部品の敵対的試験の有無を数える（表示のみで、NG にはしない）
// {
//   "責務": "components 配下で adversarial.test.mjs を持つ部品を数えて表示用の結果を作る",
//   "処理": [
//     "対象パスから部品名を取り出す",
//     "部品名を重複なく集める",
//     "件数と部品名の一覧を理由に含める"
//   ],
//   "引数": {"files": "リポジトリ相対の POSIX パスの配列"},
//   "戻り値": {"result": "検査結果（ok は常に真。情報表示のみ）"},
//   "エラー": "なし。該当が無ければ件数0として返す"
// }
export function checkComponentAdversarial(files) {
  // 試験ファイルのある部品名の集合を作る
  const withTest = new Set();
  for (const f of files) {
    const m = COMPONENT_ADVERSARIAL.exec(f);
    if (m) withTest.add(m[1]);
  }
  // 表示のみの検査なので、件数と部品名を理由として返す（NG にはしない）
  const names = [...withTest].sort();
  return makeResult(
    '敵対的試験のある部品',
    true,
    `${names.length} 件: ${names.join(', ') || 'なし'}`,
  );
}

// packages/host と packages/core に敵対的試験が1つ以上あるかを確かめる
// {
//   "責務": "各パッケージの敵対的試験ファイルの存在を確かめる",
//   "処理": [
//     "パッケージ毎のパターンに一致するファイルを探す",
//     "一致が1件も無いパッケージを NG にする"
//   ],
//   "引数": {"files": "リポジトリ相対の POSIX パスの配列"},
//   "戻り値": {"results": "パッケージ毎の検査結果の配列"},
//   "エラー": "なし。該当が無ければ NG の結果を返す"
// }
export function checkPackageAdversarial(files) {
  // パッケージ毎に一致ファイルを数えて結果を作る
  return PACKAGE_ADVERSARIAL.map(({ label, pattern }) => {
    const matched = files.filter((f) => pattern.test(f));
    if (matched.length === 0) {
      return makeResult(`${label} の敵対的試験`, false, `adversarial-*.test.mjs が無い (${label}/test/)`);
    }
    return makeResult(`${label} の敵対的試験`, true, `${matched.length} 件あり`);
  });
}

// 必須の安全文書が揃っているかを確かめる
// {
//   "責務": "docs/security-isolation.md と docs/emergency-stop.md の存在を確かめる",
//   "処理": [
//     "必須文書ごとにファイル一覧へ含まれるかを見る",
//     "無い文書を理由に列挙する"
//   ],
//   "引数": {"files": "リポジトリ相対の POSIX パスの配列"},
//   "戻り値": {"results": "文書毎の検査結果の配列"},
//   "エラー": "なし。無い文書は NG の結果として返す"
// }
export function checkRequiredDocs(files) {
  // 文書毎に存在を判定する
  const set = new Set(files);
  return REQUIRED_DOCS.map((doc) =>
    set.has(doc)
      ? makeResult(doc, true, '存在する')
      : makeResult(doc, false, '存在しない'),
  );
}

// 検査結果の一覧から、NG の有無を判定する
// {
//   "責務": "全検査の結果から終了コードを決める",
//   "処理": ["ok が偽の検査が1つでもあれば 1、無ければ 0 を返す"],
//   "引数": {"results": "検査結果の配列"},
//   "戻り値": {"exitCode": "0 または 1"},
//   "エラー": "なし"
// }
export function exitCodeFor(results) {
  // NG が1つでもあれば 1
  return results.some((r) => !r.ok) ? 1 : 0;
}

// 指定ディレクトリ配下の全ファイルを、リポジトリ相対の POSIX パスで列挙する
// {
//   "責務": "検査対象の探索に使うファイル一覧を作る",
//   "処理": [
//     "存在しないディレクトリは無視する",
//     "node_modules と .git は読まない",
//     "再帰的に走査して相対パスを集める"
//   ],
//   "引数": {"root": "リポジトリルートの絶対パス", "dirs": "リポジトリ相対のディレクトリ名の配列"},
//   "戻り値": {"files": "リポジトリ相対の POSIX パスの配列"},
//   "エラー": "存在しないディレクトリは空として扱い、例外は投げない"
// }
function listFiles(root, dirs) {
  // 対象ディレクトリを順に再帰走査する
  const out = [];
  const walk = (abs) => {
    let entries;
    try {
      entries = readdirSync(abs);
    } catch {
      // 存在しない、または読めないディレクトリは飛ばす
      return;
    }
    for (const name of entries) {
      if (name === 'node_modules' || name === '.git') continue;
      const full = join(abs, name);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        out.push(relative(root, full).split(sep).join(posix.sep));
      }
    }
  };
  for (const d of dirs) walk(join(root, d));
  return out;
}

// 全検査を実行して結果を表示し、終了コードを返す
// {
//   "責務": "安全受入ゲートの検査を通して実行し、結果を表示する",
//   "処理": [
//     "リポジトリ内の対象ファイル一覧を集める",
//     "3種類の検査を行う",
//     "各検査の OK / NG と理由を表示する",
//     "NG の有無から終了コードを決める"
//   ],
//   "引数": {"root": "リポジトリルートの絶対パス（省略時は本スクリプトの親）"},
//   "戻り値": {"exitCode": "0 または 1"},
//   "エラー": "ファイル探索の失敗は空の一覧として扱う"
// }
export function runGate(root = REPO_ROOT) {
  // 検査対象のディレクトリ一覧（部品・パッケージ・文書）から files を集める
  const files = listFiles(root, ['components', 'packages', 'docs']);
  const results = [
    checkComponentAdversarial(files),
    ...checkPackageAdversarial(files),
    ...checkRequiredDocs(files),
  ];
  // 結果を1行ずつ表示する
  for (const r of results) {
    console.log(`${r.ok ? 'OK' : 'NG'} ${r.name}: ${r.message}`);
  }
  return exitCodeFor(results);
}

// 直接実行された時だけ検査を走らせる（import 時には走らせない）
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runGate();
}
