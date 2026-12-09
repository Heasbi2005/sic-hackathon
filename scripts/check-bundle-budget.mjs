/**
 * scripts/check-bundle-budget.mjs — the guard the chunk-size warning failed to be.
 *
 * ## Why the default Vite warning was useless here
 *
 * It fired on `html2pdf` (935 kB), a chunk that lives behind a dynamic
 * `import()` and is fetched only when someone exports a PDF. No user downloads it
 * on a page load. Meanwhile nobody was watching the payload everybody *does*
 * download — which is the number that decides whether the app feels slow.
 *
 * Raising the limit silences a warning; this script replaces it with something
 * that can actually fail:
 *
 *   1. first-paint JS (the <script> and modulepreload tags in dist/index.html)
 *   2. the largest single chunk loaded on first paint
 *   3. a check that the heavy exporters are still lazy, not accidentally
 *      imported into the entry graph
 *
 * Run by `npm run check:bundle` and in CI after a build.
 */
import { readFileSync, statSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const DIST = resolve(process.cwd(), 'dist');
const INDEX = resolve(DIST, 'index.html');

/** Budgets. Raise them deliberately, with a reason, never to make a build pass. */
const BUDGETS = {
  /** Everything the browser must download before first paint, uncompressed. */
  firstPaintJsKb: 620,
  /** The single largest entry chunk. */
  largestEntryChunkKb: 460,
  /** Libraries that must only ever be reachable through a dynamic import. */
  lazyOnly: ['html2pdf', 'BarcodeScanner', 'xlsx'],
};

if (!existsSync(INDEX)) {
  console.error('check:bundle — dist/index.html not found. Run `npm run build` first.');
  process.exit(2);
}

const html = readFileSync(INDEX, 'utf8');

/** Files referenced directly by index.html: what first paint must fetch. */
const referenced = [...html.matchAll(/(?:src|href)="\/(assets\/[A-Za-z0-9_.-]+\.js)"/g)].map(m => m[1]);
const unique = [...new Set(referenced)];

const rows = unique.map(rel => {
  const file = resolve(DIST, rel);
  const size = existsSync(file) ? statSync(file).size : 0;
  return { rel, kb: size / 1024 };
});

const totalKb = rows.reduce((sum, row) => sum + row.kb, 0);
const largest = rows.reduce((a, b) => (b.kb > a.kb ? b : a), { rel: '—', kb: 0 });

const failures = [];
if (totalKb > BUDGETS.firstPaintJsKb) {
  failures.push(
    `first-paint JS is ${totalKb.toFixed(1)} kB, budget ${BUDGETS.firstPaintJsKb} kB`,
  );
}
if (largest.kb > BUDGETS.largestEntryChunkKb) {
  failures.push(
    `largest entry chunk ${largest.rel} is ${largest.kb.toFixed(1)} kB, budget ${BUDGETS.largestEntryChunkKb} kB`,
  );
}

// A "lazy-only" library appearing in the entry graph means a static import crept in.
const eagerRefs = unique.map(rel => ({ rel, body: readFileSync(resolve(DIST, rel), 'utf8') }));
for (const name of BUDGETS.lazyOnly) {
  const eager = eagerRefs.find(entry => entry.body.includes(name) && !entry.rel.includes(name));
  if (eager) failures.push(`${name} is imported eagerly by ${eager.rel} — it must stay behind a dynamic import()`);
}

for (const row of rows.sort((a, b) => b.kb - a.kb)) {
  console.log(`  ${row.kb.toFixed(1).padStart(8)} kB  ${row.rel}`);
}
console.log(`  ${'—'.repeat(8)}`);
console.log(`  ${totalKb.toFixed(1).padStart(8)} kB  first paint total (budget ${BUDGETS.firstPaintJsKb})`);

if (failures.length) {
  console.error('\n❌ check:bundle failed');
  for (const failure of failures) console.error(`   - ${failure}`);
  process.exit(1);
}

console.log('\n✅ check:bundle passed');
