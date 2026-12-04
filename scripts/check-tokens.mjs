import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const PHASE_3_DEBT_ALLOWLIST = new Set([
  // Standalone HTML templates rendered outside React CSS root:
  'src/components/reports/VisualReportModal.tsx',
  'src/utils/pdfExport.ts',
]);

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (/\.(tsx?|css|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const files = [
  path.join(ROOT, 'index.html'),
  ...walk(path.join(ROOT, 'src')),
];

const errors = [];
const debtCounts = [];

const HEX_COLOR_RE = /(^|[^&\w/])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const BRAND_REF_RE = /\bzoho\b/i;
const DISALLOWED_FONT_RE = /(Zoho\s*Puvi|IBM\s*Plex|Tajawal|['"]Cairo['"]|['"]Outfit['"]|['"]Somar\s*Rounded['"])/i;
const PHYSICAL_DIR_RE = /(?:^|[\s"'`])(?:left-|right-|pl-|pr-|ml-|mr-|text-left|text-right|border-l-|border-r-|rounded-l-|rounded-r-)[a-zA-Z0-9-]*/;

for (const absPath of files) {
  const relPath = path.relative(ROOT, absPath).split(path.sep).join('/');
  const content = fs.readFileSync(absPath, 'utf8');
  const lines = content.split(/\r?\n/);

  let hexDebtInFile = 0;

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    // 1. Forbidden reference brand name
    if (BRAND_REF_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Forbidden brand reference found`);
    }

    // 2. Hardcoded font family names outside tokens.css, @font-face in fonts.css, and Google Fonts URL
    const isFontAllowedFile =
      relPath === 'src/styles/tokens.css' ||
      relPath === 'src/styles/fonts.css';
    const isGoogleFontsLink =
      (relPath === 'index.html' || relPath === 'src/utils/pdfExport.ts') &&
      line.includes('fonts.googleapis.com/css2?family=Outfit');

    if (!isFontAllowedFile && !isGoogleFontsLink && DISALLOWED_FONT_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Hardcoded font family outside tokens.css / @font-face`);
    }

    // 3. Hardcoded hex colors outside tokens.css (and tracked Phase 3 page debt)
    if (relPath !== 'src/styles/tokens.css') {
      const matches = line.match(HEX_COLOR_RE);
      if (matches && matches.length > 0) {
        if (PHASE_3_DEBT_ALLOWLIST.has(relPath)) {
          hexDebtInFile += matches.length;
        } else {
          errors.push(`${relPath}:${lineNum} — Hardcoded hex color (${matches.map(m => m.trim()).join(', ')})`);
        }
      }
    }
    // 4. Physical left/right CSS utilities in pages, patterns, and UI primitives
    if (
      relPath.startsWith('src/pages/') ||
      relPath.startsWith('src/components/patterns/') ||
      relPath.startsWith('src/components/ui/')
    ) {
      if (PHYSICAL_DIR_RE.test(line)) {
        errors.push(`${relPath}:${lineNum} — Physical directional CSS utility (use logical start/end/ps/pe/ms/me)`);
      }
    }
  });

  if (hexDebtInFile > 0) {
    debtCounts.push({ relPath, count: hexDebtInFile });
  }
}

if (errors.length > 0) {
  console.error('❌ check:tokens failed:\n');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('✅ check:tokens passed (0 forbidden brand refs, 0 hardcoded fonts, 0 shared-layer hex colors).');
if (debtCounts.length > 0) {
  const totalDebt = debtCounts.reduce((sum, item) => sum + item.count, 0);
  console.log(`ℹ️  Tracked Phase 3 page/print-template hex debt: ${totalDebt} occurrences across ${debtCounts.length} files.`);
}
