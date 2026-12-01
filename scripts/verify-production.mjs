const base = process.argv[2] || 'https://v-inventory-sys-v2.sayedtag01000.workers.dev';
const cases = [
  ['/api/health', 'GET', 200, 'application/json'],
  ['/api/auth/me', 'GET', 401, 'application/json'],
  ['/api/inventory/data', 'GET', 401, 'application/json'],
  ['/api/inventory/products', 'POST', 401, 'application/json'],
  ['/products/direct-refresh-check/edit', 'GET', 200, 'text/html'],
];
for (const [route, method, status, type] of cases) {
  const response = await fetch(base + route, {
    method, redirect: 'manual', headers: { Origin: base, 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  if (response.status !== status || !response.headers.get('content-type')?.includes(type)) {
    throw new Error(`${method} ${route}: unexpected ${response.status}`);
  }
  console.log(`PASS ${method} ${route}: ${response.status}`);
}
const csrf = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { Origin: 'https://invalid.example' } });
if (csrf.status !== 403) throw new Error('Cross-origin write was not rejected');
console.log('PASS cross-origin mutation rejected: 403');
const oauth = await fetch(base + '/api/auth/google', { redirect: 'manual' });
if (oauth.status !== 302 || new URL(oauth.headers.get('location')).origin !== 'https://accounts.google.com' || !oauth.headers.get('set-cookie')?.includes('HttpOnly')) {
  throw new Error('OAuth start is not correctly configured');
}
console.log('PASS Google OAuth redirect and HttpOnly state cookie');
