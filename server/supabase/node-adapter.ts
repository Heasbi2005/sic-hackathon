/** Converts Node's (req, res) to a Web Request/Response pair and back. */
import type { IncomingMessage, ServerResponse } from 'node:http';

export async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || ((req.socket as any).encrypted ? 'https' : 'http');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost');
  const url = new URL(req.url || '/', `${proto}://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else if (value !== undefined) headers.set(key, value);
  }
  const method = (req.method || 'GET').toUpperCase();
  let body: Buffer | undefined;
  if (!['GET', 'HEAD'].includes(method)) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    body = Buffer.concat(chunks);
  }
  return new Request(url, { method, headers, body: body && body.length ? new Uint8Array(body) : undefined });
}

export async function sendWebResponse(res: ServerResponse, response: Response) {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => { if (key !== 'set-cookie') headers[key] = value; });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(response.status, headers);
  res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
}
