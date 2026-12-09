/**
 * tests/unit/bundle-budget.test.ts
 *
 * `scripts/check-bundle-budget.mjs` is the guard that replaced Vite's chunk-size
 * warning. A guard that cannot fail is decoration, so this proves it fails — by
 * building against a doctored dist/ where a heavy library has leaked into the
 * eager graph.
 *
 * The budget script reads `dist/`, which only exists after a build. When there is
 * no build in the working tree (the isolated test runner copies `scripts/` but
 * not `dist/`), the test asserts the script's refusal path instead, so it is
 * meaningful in both environments.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = process.cwd();
const script = resolve(repo, 'scripts/check-bundle-budget.mjs');
const dist = resolve(repo, 'dist');

const run = (cwd: string) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8', timeout: 30_000 });

describe('bundle budget', () => {
  test('with no build present it refuses instead of passing silently', () => {
    const empty = mkdtempSync(join(tmpdir(), 'bundle-budget-'));
    try {
      // The script resolves dist relative to cwd, so an empty dir has no build.
      const result = run(empty);
      assert.equal(result.status, 2, 'a missing build must not be reported as success');
      assert.match(result.stderr, /not found|npm run build/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test('a build within budget passes and reports the first-paint total', () => {
    if (!existsSync(join(dist, 'index.html'))) return; // no build in this tree
    const result = run(repo);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /first paint total/);
    assert.match(result.stdout, /check:bundle passed/);
  });

  test('an eager import of a lazy-only library fails the check', () => {
    if (!existsSync(join(dist, 'index.html'))) return;

    // Copy the real dist so the budget numbers stay realistic, then poison one
    // eagerly-loaded chunk with the name of a library that must stay lazy.
    const staged = mkdtempSync(join(tmpdir(), 'bundle-budget-'));
    const stagedDist = join(staged, 'dist');
    mkdirSync(join(stagedDist, 'assets'), { recursive: true });
    try {
      const html = spawnSync(process.execPath, ['-e', 'process.stdout.write(require("fs").readFileSync("dist/index.html","utf8"))'], { cwd: repo, encoding: 'utf8' }).stdout;
      writeFileSync(join(stagedDist, 'index.html'), html);

      // Write a small entry chunk that mentions html2pdf statically.
      const entry = html.match(/src="\/assets\/([A-Za-z0-9_.-]+\.js)"/);
      assert.ok(entry, 'could not find the entry script in dist/index.html');
      writeFileSync(join(stagedDist, 'assets', entry![1]), 'import "html2pdf.js"; console.log("eager");');
      // Any modulepreload siblings, so the script finds them.
      for (const match of html.matchAll(/href="\/assets\/([A-Za-z0-9_.-]+\.js)"/g)) {
        const file = join(stagedDist, 'assets', match[1]);
        if (!existsSync(file)) writeFileSync(file, 'console.log("ok")');
      }

      const result = run(staged);
      assert.notEqual(result.status, 0, 'an eager heavy import must fail the budget');
      assert.match(result.stderr, /imported eagerly|budget/);
    } finally {
      rmSync(staged, { recursive: true, force: true });
    }
  });
});
