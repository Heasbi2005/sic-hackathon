import { isSafeRedirect, safeRedirect } from './safeRedirect';

export const INVITE_NEXT_KEY = 'vinventory_invite_next';

export function rememberInviteNext(raw: string | null | undefined) {
  if (typeof window === 'undefined' || !raw) return;
  const next = safeRedirect(raw, '');
  if (!next.startsWith('/invite')) return;
  try {
    window.sessionStorage.setItem(INVITE_NEXT_KEY, next);
  } catch {
    // Ignore storage failures.
  }
}

export function readInviteNext(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.sessionStorage.getItem(INVITE_NEXT_KEY);
    if (value && isSafeRedirect(value) && value.startsWith('/invite')) return value;
  } catch {
    return null;
  }
  return null;
}

export function clearInviteNext() {
  try {
    window.sessionStorage.removeItem(INVITE_NEXT_KEY);
  } catch {
    // Ignore storage failures.
  }
}
