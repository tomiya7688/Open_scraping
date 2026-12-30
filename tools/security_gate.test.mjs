// 安全受入ゲートの純粋関数の判定を試験する（node:test）。
// 入力はファイル一覧の配列だけなので、実ファイルには触れない。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  checkComponentAdversarial,
  checkPackageAdversarial,
  checkRequiredDocs,
  exitCodeFor,
} from './security_gate.mjs';

// 全部そろった想定のファイル一覧
const ALL_FILES = [
  'components/acquisition-router/test/adversarial.test.mjs',
  'components/image-filter/test/adversarial.test.mjs',
  'packages/host/test/adversarial-host.test.mjs',
  'packages/core/test/adversarial-stage-memory.test.mjs',
  'docs/security-isolation.md',
  'docs/emergency-stop.md',
];

// 部品の敵対的試験は、試験ファイルがある部品の数として数えられる
test('部品の敵対的試験: 2部品あれば件数2と部品名を表示する', () => {
  const r = checkComponentAdversarial(ALL_FILES);
  assert.equal(r.ok, true);
  assert.match(r.message, /^2 件: /);
  assert.match(r.message, /acquisition-router/);
  assert.match(r.message, /image-filter/);
});

test('部品の敵対的試験: 無ければ件数0で、表示のみのため ok は真', () => {
  const r = checkComponentAdversarial(['docs/security-isolation.md']);
  assert.equal(r.ok, true);
  assert.match(r.message, /^0 件/);
});

// パッケージの敵対的試験: 全部ある・一部無い・全部無い
test('パッケージの敵対的試験: 全部ある場合は両方 OK', () => {
  const results = checkPackageAdversarial(ALL_FILES);
  assert.equal(results.length, 2);
  assert.deepEqual(results.map((r) => r.ok), [true, true]);
});

test('パッケージの敵対的試験: core だけ無い場合は core のみ NG', () => {
  const files = ALL_FILES.filter((f) => !f.startsWith('packages/core/'));
  const results = checkPackageAdversarial(files);
  assert.equal(results[0].ok, true);
  assert.equal(results[1].ok, false);
  assert.match(results[1].message, /packages\/core/);
});

test('パッケージの敵対的試験: 全部無い場合は両方 NG', () => {
  const results = checkPackageAdversarial(['docs/emergency-stop.md']);
  assert.deepEqual(results.map((r) => r.ok), [false, false]);
});

// 安全文書: 全部ある・一部無い・全部無い
test('安全文書: 両方ある場合は全部 OK', () => {
  const results = checkRequiredDocs(ALL_FILES);
  assert.deepEqual(results.map((r) => r.ok), [true, true]);
});

test('安全文書: emergency-stop だけ無い場合はその文書のみ NG', () => {
  const results = checkRequiredDocs(['docs/security-isolation.md']);
  assert.equal(results[0].ok, true);
  assert.equal(results[1].ok, false);
  assert.equal(results[1].name, 'docs/emergency-stop.md');
});

test('安全文書: 両方無い場合は全部 NG', () => {
  const results = checkRequiredDocs([]);
  assert.deepEqual(results.map((r) => r.ok), [false, false]);
});

// 終了コード: NG が1つでもあれば 1
test('終了コード: 全部 OK なら 0、NG が1つでもあれば 1', () => {
  assert.equal(exitCodeFor([{ ok: true }, { ok: true }]), 0);
  assert.equal(exitCodeFor([{ ok: true }, { ok: false }]), 1);
});
