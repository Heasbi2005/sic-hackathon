// Target the deployment explicitly:
//   npm run verify:production -- https://<your-deployment-host>
// There is no hardcoded default on purpose: this script used to point at a
// retired workers.dev host, so a green run said nothing about the live app.
const base = process.argv[2];
if (!base) {
  console.error('Usage: npm run verify:production -- https://<your-deployment-host>');
  process.exitCode = 2;
  process.exit();
}
const cases = [
  ['/api/health', 'GET', 200, 'application/json'],
  ['/api/auth/me', 'GET', 401, 'application/json'],
  ['/api/inventory/data', 'GET', 401, 'application/json'],
  ['/api/inventory/products', 'POST', 401, 'application/json'],
  // Deep-link a real route, not the retired /products path: this checks the SPA
  // fallback still serves index.html for a direct refresh.
  ['/inventory/items/direct-refresh-check/edit', 'GET', 200, 'text/html'],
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
const legacyGoogle = await fetch(base + '/api/auth/google', { redirect: 'manual' });
const location = legacyGoogle.headers.get('location') || '';
if (legacyGoogle.status !== 302 || !location.includes('/login')) {
  throw new Error('Legacy /api/auth/google should redirect to login, got ' + legacyGoogle.status + ' ' + location);
}
console.log('PASS legacy Google auth route redirects to login');
