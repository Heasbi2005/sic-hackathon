/**
 * Vercel serverless function for every /api/* request.
 * scripts/build-vercel.mjs bundles this file into .vercel/output/functions/api.func.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApi } from './supabase/api';
import { sendWebResponse, toWebRequest } from './supabase/node-adapter';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const request = await toWebRequest(req);
  const url = new URL(request.url);
  // The route rewrites /api/<path> to /api?__path=<path>; keep the original path either way.
  let path = url.pathname;
  const rewritten = url.searchParams.get('__path');
  if ((path === '/api' || path === '/api/') && rewritten !== null) path = `/api/${rewritten.replace(/^\/+/, '')}`;
  url.searchParams.delete('__path');
  const clean = new Request(url.toString(), request);
  await sendWebResponse(res, await handleApi(clean, process.env, path));
}
