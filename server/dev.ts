/**
 * Local development: Vite (frontend with hot reload) + the Supabase API on one port.
 *   npm run dev   ->  http://localhost:3000
 * Reads Supabase keys from .env.local (see .env.example).
 */
import http from 'node:http';
import { config } from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { handleApi } from './supabase/api';
import { sendWebResponse, toWebRequest } from './supabase/node-adapter';

config({ path: '.env.local' });
config();

const port = Number(process.env.PORT || 3000);
const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });

http.createServer(async (req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (path.startsWith('/api/') || path === '/health' || path === '/ready') {
    try {
      await sendWebResponse(res, await handleApi(await toWebRequest(req), process.env));
    } catch (error) {
      console.error(error);
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'INTERNAL_ERROR' }));
    }
    return;
  }
  vite.middlewares(req, res);
}).listen(port, () => {
  const missing = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'].filter(k => !process.env[k]);
  console.log(`\n  Store app running at http://localhost:${port}`);
  if (missing.length) console.warn(`  Missing in .env.local: ${missing.join(', ')} (login will not work)\n`);
});
