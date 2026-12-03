import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATE_EXTS = ['.ts', '.tsx', '.mts', '.js', '.mjs'] as const;

export interface RepoArtifact {
  relPath: string;
  absPath: string;
  size: number;
  readText: () => string;
}

function validateRelativeRepoPath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized || path.isAbsolute(normalized) || normalized.startsWith('..')) {
    throw new Error(`Invalid repository relative path "${relPath}": must remain inside REPO_ROOT.`);
  }
  const abs = path.resolve(REPO_ROOT, normalized);
  const rel = path.relative(REPO_ROOT, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path "${relPath}" escapes REPO_ROOT (${REPO_ROOT}).`);
  }
  return normalized;
}

export function assertRepoArtifact(relPath: string): RepoArtifact {
  const normalized = validateRelativeRepoPath(relPath);
  const absPath = path.resolve(REPO_ROOT, normalized);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing mandated repository artifact "${normalized}" (expected at ${absPath}).`);
  }
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new Error(`Expected file for repository artifact "${normalized}" at ${absPath}.`);
  }
  if (stat.size <= 0) {
    throw new Error(`Repository artifact "${normalized}" is empty (0 bytes) at ${absPath}.`);
  }
  return {
    relPath: normalized,
    absPath,
    size: stat.size,
    readText: () => fs.readFileSync(absPath, 'utf8'),
  };
}

function stripKnownExtension(relPath: string): string {
  for (const ext of CANDIDATE_EXTS) {
    if (relPath.endsWith(ext)) {
      return relPath.slice(0, -ext.length);
    }
  }
  return relPath;
}

export async function loadMandatedModule<T = Record<string, unknown>>(relPath: string): Promise<T> {
  const normalized = validateRelativeRepoPath(relPath);
  const base = stripKnownExtension(normalized);
  const candidateFiles = [
    ...CANDIDATE_EXTS.map((ext) => `${base}${ext}`),
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.mts`,
    `${base}/index.js`,
  ];

  const found = candidateFiles.find((candidate) => {
    const abs = path.resolve(REPO_ROOT, candidate);
    return fs.existsSync(abs) && fs.statSync(abs).isFile();
  });

  if (!found) {
    throw new Error(
      `Missing mandated module "${relPath}" (checked ${candidateFiles.join(', ')}). Ensure the corresponding Stage 1-3 implementation file exists.`,
    );
  }

  // Build an extensionless relative specifier from tests/e2e_v3/helpers/ (zero @/ aliases).
  const foundNoExt = stripKnownExtension(found);
  const relFromHelpers = path.relative(HELPERS_DIR, path.resolve(REPO_ROOT, foundNoExt)).replace(/\\/g, '/');
  const specifier = relFromHelpers.startsWith('.') ? relFromHelpers : `./${relFromHelpers}`;

  try {
    return (await import(specifier)) as T;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed loading mandated module "${relPath}" via "${specifier}": ${reason}`);
  }
}

export function resolveSymbol<T = unknown>(
  mod: unknown,
  candidates: readonly string[],
  contextLabel?: string,
): T {
  const record = (mod ?? {}) as Record<string, unknown>;
  const defaultExport =
    record.default && (typeof record.default === 'object' || typeof record.default === 'function')
      ? (record.default as Record<string, unknown>)
      : undefined;

  for (const name of candidates) {
    if (name === 'default' && record.default !== undefined) {
      return record.default as T;
    }
    if (record[name] !== undefined) {
      return record[name] as T;
    }
    if (defaultExport && defaultExport[name] !== undefined) {
      return defaultExport[name] as T;
    }
  }

  const foundKeys = [
    ...Object.keys(record),
    ...(defaultExport ? Object.keys(defaultExport).map((k) => `default.${k}`) : []),
  ];
  throw new Error(
    `Missing mandated export in ${contextLabel ?? 'module'}: tried [${candidates.join(', ')}]; found exports [${foundKeys.join(', ')}].`,
  );
}
