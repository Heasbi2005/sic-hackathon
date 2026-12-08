import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

/**
 * Allowlist notes (Phase 4):
 * - Print/PDF HTML templates keep hex because they render outside the CSS token root.
 * - `src/components/ui/**` may contain raw button/input/select/textarea (primitives).
 * - Agent screens keep raw controls for now (AI owner); listed as shared-compat exceptions in the report.
 */
const PHASE_3_DEBT_ALLOWLIST = new Set([
  'src/components/reports/VisualReportModal.tsx',
  'src/utils/pdfExport.ts',
]);

const RAW_CONTROL_ALLOWLIST = new Set([
  ...[...PHASE_3_DEBT_ALLOWLIST],
]);

const INLINE_STYLE_ALLOWLIST = new Set([
  ...PHASE_3_DEBT_ALLOWLIST,
  // Pre-Phase-4 positioning / portal layouts (tracked debt; prefer tokens on touch):
  'src/components/common/AssetSlot.tsx',
  'src/components/common/SearchableProductSelect.tsx',
  'src/components/layout/Header.tsx',
  'src/pages/MovementsPage.tsx',
  // Pure geometry driven by measurement at runtime — there is no class for
  // "put this box at these pixel coordinates". Colors and radii here are tokens.
  'src/context/AiMentionContext.tsx',
  // Scroll progress: a motion value folded onto transform scale. The color and
  // height are tokens; only the interpolation is inline.
  'src/components/website/WebsiteHeader.tsx',
]);

const ARBITRARY_VALUE_ALLOWLIST = new Set([
  'src/styles/tokens.css',
  'src/index.css',
]);

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'agent') continue; // AI owner surface — do not lint-delete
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
const warnings = [];

const HEX_COLOR_RE = /(^|[^&\w/])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const BRAND_REF_RE = /\bzoho\b/i;
const DISALLOWED_FONT_RE = /(Zoho\s*Puvi|IBM\s*Plex|Tajawal|['"]Cairo['"]|['"]Outfit['"]|['"]Somar\s*Rounded['"])/i;
const PHYSICAL_DIR_RE = /(?:^|[\s"'`])(?:left-|right-|pl-|pr-|ml-|mr-|text-left|text-right|border-l-|border-r-|rounded-l-|rounded-r-)[a-zA-Z0-9-]*/;
const ARBITRARY_COLOR_RE = /\b(?:bg|text|border|ring|outline|from|to|via|fill|stroke|shadow)-\[#[0-9a-fA-F]{3,8}\]/;
const ARBITRARY_SIZE_RE = /\b(?:w|h|min-w|min-h|max-w|max-h|p[setrxy]?|m[setrxy]?|gap|top|bottom|start|end|inset|text|rounded|leading|tracking)-\[(?:\d|\.|px|rem|em|%|vh|vw)/;
const INLINE_STYLE_RE = /\bstyle=\{\{/;
const RAW_CONTROL_RE = /<(button|input|select|textarea)\b/;

for (const absPath of files) {
  const relPath = path.relative(ROOT, absPath).split(path.sep).join('/');
  const content = fs.readFileSync(absPath, 'utf8');
  const lines = content.split(/\r?\n/);

  let hexDebtInFile = 0;
  const inUiPrimitives = relPath.startsWith('src/components/ui/');

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;

    if (BRAND_REF_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Forbidden brand reference found`);
    }

    const isFontAllowedFile =
      relPath === 'src/styles/tokens.css' ||
      relPath === 'src/styles/fonts.css' ||
      relPath === 'src/utils/pdfExport.ts';
    const isGoogleFontsLink =
      (relPath === 'index.html' || relPath === 'src/utils/pdfExport.ts') &&
      line.includes('fonts.googleapis.com/css2?family=');

    if (!isFontAllowedFile && !isGoogleFontsLink && DISALLOWED_FONT_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Hardcoded font family outside tokens.css / @font-face`);
    }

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

    if (
      relPath.startsWith('src/pages/') ||
      relPath.startsWith('src/components/patterns/') ||
      relPath.startsWith('src/components/ui/')
    ) {
      if (PHYSICAL_DIR_RE.test(line)) {
        errors.push(`${relPath}:${lineNum} — Physical directional CSS utility (use logical start/end/ps/pe/ms/me)`);
      }
    }

    // Phase 4: arbitrary colors / inline styles are errors; arbitrary sizes warn.
    if (!ARBITRARY_VALUE_ALLOWLIST.has(relPath) && ARBITRARY_COLOR_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Arbitrary Tailwind color; use a semantic token`);
    }
    if (!ARBITRARY_VALUE_ALLOWLIST.has(relPath) && ARBITRARY_SIZE_RE.test(line)) {
      warnings.push(`${relPath}:${lineNum} — Arbitrary Tailwind size; prefer spacing/type scale`);
    }
    if (!INLINE_STYLE_ALLOWLIST.has(relPath) && INLINE_STYLE_RE.test(line)) {
      errors.push(`${relPath}:${lineNum} — Inline style object; prefer tokens/classes`);
    }

    // Raw HTML controls outside ui primitives — warn first so AI surfaces stay untouched as errors
    if (
      !inUiPrimitives &&
      !RAW_CONTROL_ALLOWLIST.has(relPath) &&
      RAW_CONTROL_RE.test(line) &&
      !relPath.startsWith('src/components/agent/') &&
      !relPath.startsWith('src/pages/AgentPage')
    ) {
      warnings.push(`${relPath}:${lineNum} — Raw <button|input|select|textarea>; prefer ui primitives`);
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
if (warnings.length > 0) {
  console.log(`ℹ️  Raw control warnings (non-blocking): ${warnings.length}`);
  for (const warning of warnings.slice(0, 40)) {
    console.log(`  - ${warning}`);
  }
  if (warnings.length > 40) console.log(`  … and ${warnings.length - 40} more`);
}
