export type AuthStatus = 'loading' | 'anonymous' | 'needs-onboarding' | 'authenticated';

const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/confirm',
  '/terms',
  '/privacy',
  '/invite',
  '/dev/ui',
]);

const AUTHENTICATED_REDIRECT_PATHS = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/verify-email',
  '/onboarding',
]);

export function isPublicRoute(path: string): boolean {
  return PUBLIC_PATHS.has(path);
}

/**
 * Pure route guard resolver.
 * Returns the target path to redirect to, or `null` when the current route may render.
 */
export function resolveRouteRedirect(
  status: AuthStatus,
  path: string,
  fullPathWithSearch: string = path
): string | null {
  if (path === '/pricing') {
    return '/#pricing';
  }

  if (status === 'loading') {
    return null;
  }

  if (status === 'needs-onboarding') {
    if (path === '/onboarding' || path === '/invite' || path === '/reset-password') return null;
    return '/onboarding';
  }

  if (status === 'authenticated') {
    if (AUTHENTICATED_REDIRECT_PATHS.has(path)) {
      return '/dashboard';
    }
    return null;
  }

  // status === 'anonymous'
  if (!isPublicRoute(path)) {
    const target = fullPathWithSearch && fullPathWithSearch.startsWith('/') ? fullPathWithSearch : path;
    return `/login?next=${encodeURIComponent(target)}`;
  }

  return null;
}
