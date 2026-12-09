/**
 * tests/unit/verify-production-target.test.ts
 *
 * `scripts/verify-production.mjs` is the only script that claims "production is
 * healthy". It had two ways of being green while proving nothing:
 *
 *  1. It defaulted to a retired `workers.dev` host, so a run said nothing about
 *     the deployment actually serving users.
 *  2. It deep-linked `/products/direct-refresh-check/edit`, a route this app
 *     retired (the canonical path is `/inventory/items/:id/edit`). Against a
 *     deployment that does not serve the old path, the check asks the wrong
 *     question.
 *
 * Both are text-level facts about the script, so they are cheap to pin: run the
 * script with no argument and assert it refuses, and assert its route table uses
 * canonical paths only.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const scriptPath = resolve(process.cwd(), 'scripts/verify-production.mjs');
const source = readFileSync(scriptPath, 'utf8');

/** Routes this app no longer emits. See the canonical route map. */
const RETIRED_PREFIXES = [
  '/products',
  '/accounts',
  '/invoices',
  '/companies',
  '/inventory-audit',
  '/agent',
  '/stock-in',
  '/stock-out',
];

describe('verify-production refuses to guess its target', () => {
  test('with no argument it exits non-zero and explains how to run it', () => {
    const result = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8', timeout: 20_000 });
    assert.notEqual(result.status, 0, 'a missing target must not be treated as success');
    assert.match(result.stderr, /Usage:/, `expected usage text, got: ${result.stderr.slice(0, 200)}`);
    // And it must say so before making any network call.
    assert.ok(!/PASS /.test(result.stdout), 'it started probing without a target');
  });

  test('no deployment host is hardcoded as a default', () => {
    assert.ok(
      !/process\.argv\[2\]\s*\|\|/.test(source),
      'the target still falls back to a hardcoded default',
    );
    // Check for a real URL, not the word: the script's own comment explains the
    // host it used to default to, and that prose must not fail this assertion.
    assert.ok(
      !/https?:\/\/[^\s'"]*workers\.dev/.test(source),
      'a retired workers.dev URL is still referenced',
    );
    assert.ok(
      !/https?:\/\/[^\s'"]*vercel\.app/.test(source),
      'a deployment host is hardcoded instead of being passed in',
    );
  });
});

describe('verify-production probes canonical routes', () => {
  test('every literal path in the case table is a live route', () => {
    const paths = [...source.matchAll(/\['(\/[^']*)'/g)].map(match => match[1]);
    assert.ok(paths.length > 0, 'no routes parsed out of the script');
    for (const path of paths) {
      for (const retired of RETIRED_PREFIXES) {
        assert.ok(
          !(path === retired || path.startsWith(`${retired}/`)),
          `${path} uses the retired route prefix ${retired}`,
        );
      }
    }
  });

  test('the deep-link check uses the canonical inventory item edit route', () => {
    assert.match(source, /\/inventory\/items\/[^']*\/edit/);
  });
});
