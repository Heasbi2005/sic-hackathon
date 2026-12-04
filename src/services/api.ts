/** Cookie sessions with durable operation IDs for uncertain mutation retries. */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit, userId = ''): Promise<Response> {
  const headers = new Headers(init?.headers || {});
  const method = (init?.method || 'GET').toUpperCase();
  const targetUrl = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  const isAuthEndpoint = targetUrl.startsWith('/api/auth/');

  let pendingKey: string | undefined;
  if (!isAuthEndpoint && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !headers.has('Idempotency-Key')) {
    const fingerprint = `${userId}:${method}:${String(input)}:${String(init?.body || '')}`;
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint))))
      .map(v => v.toString(16).padStart(2, '0'))
      .join('');
    pendingKey = `inventory_pending_operation:${hash}`;
    let operationId: string | null = null;
    try { operationId = sessionStorage.getItem(pendingKey); } catch {}
    operationId ||= crypto.randomUUID();
    try { sessionStorage.setItem(pendingKey, operationId); } catch {}
    headers.set('Idempotency-Key', operationId);
  }

  const options = { ...init, headers, credentials: 'include' as RequestCredentials };
  let response: Response;
  if (isAuthEndpoint && !['GET', 'HEAD'].includes(method)) {
    response = await fetch(input, options);
  } else {
    try { response = await fetch(input, options); }
    catch { response = await fetch(input, options); }
    if ([502, 503, 504].includes(response.status)) {
      await new Promise(resolve => setTimeout(resolve, 300));
      response = await fetch(input, options);
    }
  }
  if (pendingKey && response.status < 500) {
    try { sessionStorage.removeItem(pendingKey); } catch {}
  }
  return response;
}
