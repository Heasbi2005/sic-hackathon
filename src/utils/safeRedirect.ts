/**
 * Validates and sanitizes internal redirect targets (`next` query parameter).
 * Accepts only relative paths starting with a single `/`.
 * Rejects protocol-relative (`//`), schemes (`https:`, `javascript:`), backslashes,
 * control characters, and encoded / double-encoded bypasses.
 */
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ENCODED_SLASH_OR_BACKSLASH_RE = /%(?:2f|5c|25)/i;

function hasUnsafeSyntax(candidate: string): boolean {
  if (!candidate || CONTROL_CHAR_RE.test(candidate)) return true;
  if (candidate.includes('\\')) return true;
  if (!candidate.startsWith('/')) return true;
  if (candidate.startsWith('//') || candidate.startsWith('/\\')) return true;
  const beforeQueryOrHash = candidate.split(/[?#]/, 1)[0];
  if (SCHEME_PREFIX_RE.test(candidate) || SCHEME_PREFIX_RE.test(beforeQueryOrHash.slice(1))) {
    return true;
  }
  return false;
}

export function isSafeRedirect(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (hasUnsafeSyntax(trimmed)) return false;

  // Reject encoded slashes/backslashes/double-percent in the path portion before normalization.
  const rawPath = trimmed.split(/[?#]/, 1)[0];
  if (ENCODED_SLASH_OR_BACKSLASH_RE.test(rawPath)) return false;

  // Decode up to twice to catch single- and double-encoded smuggling attempts.
  let current = trimmed;
  for (let i = 0; i < 2; i += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return false;
    }
    if (decoded !== current) {
      if (hasUnsafeSyntax(decoded)) return false;
      const decodedPath = decoded.split(/[?#]/, 1)[0];
      if (decodedPath.startsWith('//') || decodedPath.includes('\\')) return false;
    }
    current = decoded;
  }

  try {
    const parsed = new URL(trimmed, 'https://app.local');
    if (parsed.origin !== 'https://app.local') return false;
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return false;
  } catch {
    return false;
  }

  return true;
}

export function safeRedirect(raw: unknown, fallback = '/dashboard'): string {
  if (!isSafeRedirect(raw)) return fallback;
  const trimmed = raw.trim();
  const parsed = new URL(trimmed, 'https://app.local');
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
