import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { sendWebResponse, toWebRequest } from '../../../server/supabase/node-adapter';
import type { ApiEnv } from '../../../server/supabase/api';

export type HandleApiFn = (
  request: Request,
  env: ApiEnv,
  pathOverride?: string,
) => Promise<Response>;

export interface SseEvent {
  id?: string;
  event?: string;
  data: string;
  json?: unknown;
  retry?: number;
  raw: string;
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  origin?: string | null;
  host?: string;
  idempotencyKey?: string;
  autoIdempotencyKey?: boolean;
}

export interface ApiResponseResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T | null;
  text: string;
  rawResponse?: Response;
}

export interface SseOpenOptions {
  lastEventId?: string | number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface SseCollectOptions {
  maxEvents?: number;
  timeoutMs?: number;
  until?: (event: SseEvent, all: SseEvent[]) => boolean;
}

export interface SseStreamClient {
  status: number;
  headers: Headers;
  nextEvent: (timeoutMs?: number) => Promise<SseEvent | null>;
  collect: (options?: SseCollectOptions) => Promise<SseEvent[]>;
  close: () => Promise<void>;
}

export interface CreateApiCookieSessionOptions {
  handleApi?: HandleApiFn;
  env: ApiEnv;
  baseUrl?: string;
  transport?: 'direct' | 'http';
}

export function parseSseChunkBuffer(
  buffer: string,
  options: { streaming?: boolean } = {},
): { events: SseEvent[]; rest: string } {
  let heldCr = '';
  let input = buffer;
  if (options.streaming && input.endsWith('\r')) {
    heldCr = '\r';
    input = input.slice(0, -1);
  }
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = normalized.split('\n\n');
  const rest = (parts.pop() ?? '') + heldCr;
  const events: SseEvent[] = [];

  for (const raw of parts) {
    if (!raw.trim()) continue;
    let id: string | undefined;
    let event: string | undefined;
    let retry: number | undefined;
    const dataLines: string[] = [];

    for (const line of raw.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colonIdx = line.indexOf(':');
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      const rawVal = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
      const value = rawVal.startsWith(' ') ? rawVal.slice(1) : rawVal;

      if (field === 'id') {
        if (!value.includes('\0')) id = value;
      } else if (field === 'event') {
        event = value;
      } else if (field === 'data') {
        dataLines.push(value);
      } else if (field === 'retry') {
        const parsedRetry = Number.parseInt(value, 10);
        if (Number.isFinite(parsedRetry)) retry = parsedRetry;
      }
    }

    if (id === undefined && event === undefined && dataLines.length === 0 && retry === undefined) {
      continue;
    }

    const data = dataLines.join('\n');
    let json: unknown;
    if (data.length > 0) {
      try {
        json = JSON.parse(data);
      } catch {
        json = undefined;
      }
    }

    events.push({
      ...(id !== undefined ? { id } : {}),
      ...(event !== undefined ? { event } : {}),
      data,
      ...(json !== undefined ? { json } : {}),
      ...(retry !== undefined ? { retry } : {}),
      raw,
    });
  }

  return { events, rest };
}

function getSetCookiesFromHeaders(headers: Headers): string[] {
  const maybeHeaders = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeHeaders.getSetCookie === 'function') {
    return maybeHeaders.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function toHeadersFromNode(rawHeaders: http.IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else if (v !== undefined) {
      headers.set(k, v);
    }
  }
  return headers;
}

function sendViaNodeHttp(
  targetUrl: URL,
  method: string,
  headers: Record<string, string>,
  bodyBytes?: Uint8Array,
): Promise<{
  status: number;
  headers: Headers;
  incoming: http.IncomingMessage;
  req: http.ClientRequest;
}> {
  return new Promise((resolve, reject) => {
    const client = targetUrl.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers,
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          headers: toHeadersFromNode(res.headers),
          incoming: res,
          req,
        });
      },
    );
    req.on('error', reject);
    if (bodyBytes && bodyBytes.length > 0) {
      req.write(Buffer.from(bodyBytes));
    }
    req.end();
  });
}

export async function createNodeApiServer(options: {
  handleApi: HandleApiFn;
  env: ApiEnv;
}) {
  const sockets = new Set<Socket>();
  const server = http.createServer(async (req, res) => {
    try {
      const webReq = await toWebRequest(req);
      const webRes = await options.handleApi(webReq, options.env);
      await sendWebResponse(res, webRes);
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Internal test server error',
          }),
        );
      } else {
        res.end();
      }
    }
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const close = async () => {
    const closePromise = new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    const maybeAll = server as http.Server & { closeAllConnections?: () => void };
    maybeAll.closeAllConnections?.();
    for (const sock of sockets) {
      sock.destroy();
    }
    sockets.clear();
    await closePromise;
  };

  return { baseUrl, server, close };
}

export function createApiCookieSession(options: CreateApiCookieSessionOptions) {
  const baseUrl = options.baseUrl ?? 'http://localhost:3000';
  const baseParsed = new URL(baseUrl);
  const useHttpTransport = options.transport === 'http';
  if (!useHttpTransport && !options.handleApi) {
    throw new Error('createApiCookieSession requires handleApi when transport is "direct".');
  }

  const jar = new Map<string, string>();

  function applySetCookies(setCookies: string[]) {
    for (const rawCookie of setCookies) {
      const semiIdx = rawCookie.indexOf(';');
      const pair = semiIdx === -1 ? rawCookie : rawCookie.slice(0, semiIdx);
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (/\bMax-Age\s*=\s*"?(?:0|-\d+)"?(?=\s*;|\s*$)/i.test(rawCookie)) {
        jar.delete(name);
      } else {
        jar.set(name, val);
      }
    }
  }

  function getCookie(name: string): string | undefined {
    const raw = jar.get(name);
    if (raw === undefined) return undefined;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  function getRawCookie(name: string): string | undefined {
    return jar.get(name);
  }

  function setCookie(name: string, value: string): void {
    jar.set(name, encodeURIComponent(value));
  }

  function clearCookies(): void {
    jar.clear();
  }

  function cookieHeader(): string {
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  function nextIdempotencyKey(prefix = 'e2e'): string {
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'e2e';
    return `${safePrefix}-${crypto.randomUUID()}`;
  }

  function buildHeaders(
    method: string,
    opts: {
      headers?: Record<string, string>;
      origin?: string | null;
      host?: string;
      idempotencyKey?: string;
      autoIdempotencyKey?: boolean;
      hasBody?: boolean;
    },
  ): Record<string, string> {
    const out: Record<string, string> = {};
    out['host'] = opts.host ?? baseParsed.host;

    const cookieStr = cookieHeader();
    if (cookieStr) {
      out['cookie'] = cookieStr;
    }

    if (opts.origin !== undefined) {
      if (opts.origin !== null) {
        out['origin'] = opts.origin;
      }
    } else if (!['GET', 'HEAD'].includes(method)) {
      out['origin'] = baseParsed.origin;
    }

    if (opts.hasBody) {
      out['content-type'] = 'application/json';
    }

    if (opts.idempotencyKey !== undefined) {
      out['idempotency-key'] = opts.idempotencyKey;
    } else if (opts.autoIdempotencyKey && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      out['idempotency-key'] = nextIdempotencyKey();
    }

    if (opts.headers) {
      for (const [k, v] of Object.entries(opts.headers)) {
        out[k.toLowerCase()] = v;
      }
    }

    return out;
  }

  async function request<T = unknown>(
    reqPath: string,
    reqOptions: ApiRequestOptions = {},
  ): Promise<ApiResponseResult<T>> {
    const method = (reqOptions.method ?? 'GET').toUpperCase();
    const targetUrl = new URL(reqPath, baseUrl);

    let bodyString: string | undefined;
    let bodyBytes: Uint8Array | undefined;
    if (reqOptions.body !== undefined) {
      bodyString =
        typeof reqOptions.body === 'string'
          ? reqOptions.body
          : JSON.stringify(reqOptions.body);
      bodyBytes = new TextEncoder().encode(bodyString);
    }

    const headersRecord = buildHeaders(method, {
      headers: reqOptions.headers,
      origin: reqOptions.origin,
      host: reqOptions.host,
      idempotencyKey: reqOptions.idempotencyKey,
      autoIdempotencyKey: reqOptions.autoIdempotencyKey,
      hasBody: bodyString !== undefined,
    });

    if (useHttpTransport) {
      const { status, headers, incoming } = await sendViaNodeHttp(
        targetUrl,
        method,
        headersRecord,
        bodyBytes,
      );
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const text = Buffer.concat(chunks).toString('utf8');
      applySetCookies(getSetCookiesFromHeaders(headers));
      let body: T | null = null;
      if (text) {
        try {
          body = JSON.parse(text) as T;
        } catch {
          body = null;
        }
      }
      return { status, headers, body, text };
    }

    const webHeaders = new Headers();
    for (const [k, v] of Object.entries(headersRecord)) {
      webHeaders.set(k, v);
    }
    const webReq = new Request(targetUrl.toString(), {
      method,
      headers: webHeaders,
      ...(bodyString !== undefined && !['GET', 'HEAD'].includes(method)
        ? { body: bodyString }
        : {}),
    });

    const response = await options.handleApi!(webReq, options.env);
    applySetCookies(getSetCookiesFromHeaders(response.headers));
    const text = await response.text();
    let body: T | null = null;
    if (text) {
      try {
        body = JSON.parse(text) as T;
      } catch {
        body = null;
      }
    }
    return { status: response.status, headers: response.headers, body, text, rawResponse: response };
  }

  async function openSse(
    reqPath: string,
    sseOptions: SseOpenOptions = {},
  ): Promise<SseStreamClient> {
    const targetUrl = new URL(reqPath, baseUrl);
    const headersRecord = buildHeaders('GET', {
      headers: {
        accept: 'text/event-stream',
        ...(sseOptions.lastEventId !== undefined
          ? { 'last-event-id': String(sseOptions.lastEventId) }
          : {}),
        ...(sseOptions.headers ?? {}),
      },
    });

    const queue: SseEvent[] = [];
    const waiters: Array<{
      resolve: (ev: SseEvent | null) => void;
      reject: (err: unknown) => void;
    }> = [];
    let buffer = '';
    let ended = false;
    let streamError: unknown = null;
    const decoder = new TextDecoder('utf-8');

    const pushChunk = (text: string) => {
      buffer += text;
      const parsed = parseSseChunkBuffer(buffer, { streaming: true });
      buffer = parsed.rest;
      for (const ev of parsed.events) {
        const waiter = waiters.shift();
        if (waiter) {
          waiter.resolve(ev);
        } else {
          queue.push(ev);
        }
      }
    };

    const finishStream = (err?: unknown) => {
      if (ended) return;
      if (buffer.trim()) {
        const flushed = parseSseChunkBuffer(`${buffer}\n\n`);
        for (const ev of flushed.events) {
          const waiter = waiters.shift();
          if (waiter) waiter.resolve(ev);
          else queue.push(ev);
        }
      }
      buffer = '';
      ended = true;
      if (err) {
        streamError = err;
        while (waiters.length > 0) {
          waiters.shift()!.reject(err);
        }
      } else {
        while (waiters.length > 0) {
          waiters.shift()!.resolve(null);
        }
      }
    };

    let status = 0;
    let headers = new Headers();
    let closeImpl: () => Promise<void>;

    if (useHttpTransport) {
      const conn = await sendViaNodeHttp(targetUrl, 'GET', headersRecord);
      status = conn.status;
      headers = conn.headers;
      applySetCookies(getSetCookiesFromHeaders(headers));

      conn.incoming.on('data', (chunk: Buffer | string) => {
        const text =
          typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
        pushChunk(text);
      });
      conn.incoming.on('end', () => {
        const tail = decoder.decode();
        if (tail) pushChunk(tail);
        finishStream();
      });
      conn.incoming.on('error', (err) => {
        finishStream(err);
      });
      conn.incoming.on('close', () => {
        finishStream();
      });

      closeImpl = async () => {
        conn.req.destroy();
        conn.incoming.destroy();
        finishStream();
      };
    } else {
      const webHeaders = new Headers();
      for (const [k, v] of Object.entries(headersRecord)) {
        webHeaders.set(k, v);
      }
      const abortController = new AbortController();
      if (sseOptions.signal) {
        if (sseOptions.signal.aborted) {
          abortController.abort(sseOptions.signal.reason);
        } else {
          sseOptions.signal.addEventListener(
            'abort',
            () => abortController.abort(sseOptions.signal?.reason),
            { once: true },
          );
        }
      }

      const webReq = new Request(targetUrl.toString(), {
        method: 'GET',
        headers: webHeaders,
        signal: abortController.signal,
      });

      const response = await options.handleApi!(webReq, options.env);
      status = response.status;
      headers = response.headers;
      applySetCookies(getSetCookiesFromHeaders(headers));

      const reader = response.body?.getReader();
      if (!reader) {
        finishStream();
        closeImpl = async () => {};
      } else {
        void (async () => {
          try {
            while (!ended) {
              const { value, done } = await reader.read();
              if (done) {
                const tail = decoder.decode();
                if (tail) pushChunk(tail);
                finishStream();
                break;
              }
              if (value) {
                pushChunk(decoder.decode(value, { stream: true }));
              }
            }
          } catch (err) {
            if (!ended) finishStream(err);
          }
        })();

        closeImpl = async () => {
          finishStream();
          abortController.abort();
          await reader.cancel().catch(() => {});
        };
      }
    }

    if (sseOptions.signal) {
      sseOptions.signal.addEventListener('abort', () => {
        void closeImpl();
      }, { once: true });
    }

    const nextEvent = (timeoutMs = 3000): Promise<SseEvent | null> => {
      if (queue.length > 0) {
        return Promise.resolve(queue.shift()!);
      }
      if (streamError) {
        return Promise.reject(streamError);
      }
      if (ended) {
        return Promise.resolve(null);
      }
      return new Promise<SseEvent | null>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const entry = {
          resolve: (ev: SseEvent | null) => {
            if (timer) clearTimeout(timer);
            resolve(ev);
          },
          reject: (err: unknown) => {
            if (timer) clearTimeout(timer);
            reject(err);
          },
        };
        waiters.push(entry);
        timer = setTimeout(() => {
          const idx = waiters.indexOf(entry);
          if (idx >= 0) waiters.splice(idx, 1);
          resolve(null);
        }, timeoutMs);
      });
    };

    const collect = async (collectOpts: SseCollectOptions = {}): Promise<SseEvent[]> => {
      const maxEvents = collectOpts.maxEvents ?? Infinity;
      const deadline = Date.now() + (collectOpts.timeoutMs ?? 2000);
      const collected: SseEvent[] = [];

      while (collected.length < maxEvents) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const ev = await nextEvent(remaining);
        if (!ev) break;
        collected.push(ev);
        if (collectOpts.until?.(ev, collected)) {
          break;
        }
      }
      return collected;
    };

    return {
      status,
      headers,
      nextEvent,
      collect,
      close: closeImpl,
    };
  }

  return {
    baseUrl,
    request,
    openSse,
    getCookie,
    getRawCookie,
    setCookie,
    clearCookies,
    cookieHeader,
    applySetCookies,
    nextIdempotencyKey,
  };
}
