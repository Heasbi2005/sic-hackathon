#!/usr/bin/env node
/**
 * scripts/ocr-service.example.mjs — a reference implementation of the OCR contract.
 *
 * `server/intake/ocrEngine.ts` speaks one very small HTTP contract:
 *
 *   POST  { mimeType, languages, variant, base64 }
 *   200   { pages: [{ pageIndex, text, meanConfidence?,
 *                     lines: [{ text, confidence?, box?, words? }] }] }
 *   4xx   permanent (bad request, unsupported type)  → not retried
 *   5xx   transient (engine crashed, overloaded)     → retried, then diagnosed
 *   429   rate limited                               → retried
 *
 * This file implements it on top of Tesseract, so the layered pipeline can actually
 * run in a deployment instead of describing itself:
 *
 *   npm i -g tesseract.js            # or: npm i tesseract.js (in this service dir)
 *   apt-get install -y tesseract-ocr tesseract-ocr-ara
 *   OCR_PORT=8081 node scripts/ocr-service.example.mjs
 *   INTAKE_OCR_URL=http://127.0.0.1:8081/ocr  npm start
 *
 * It is an EXAMPLE, not a dependency of the app: the app never imports it, and the
 * build does not need Tesseract installed. Nothing here parses invoices — it returns
 * text and boxes only, which is the whole point of the engine abstraction.
 *
 * Two implementations are included because they fail differently:
 *   ENGINE=tesseract (default)  native Tesseract, word boxes + confidences
 *   ENGINE=echo                 a stub that returns UNSATISFIABLE input straight
 *                               back, for smoke-testing the wiring without OCR
 */

import { createServer } from 'node:http';

const PORT = Number(process.env.OCR_PORT || 8081);
const ENGINE = String(process.env.ENGINE || 'tesseract').toLowerCase();
const LANG = String(process.env.OCR_LANG || 'ara+eng');
const MAX_BODY = 25 * 1024 * 1024;

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Group Tesseract's word list into lines.
 *
 * Tesseract returns words bottom-up on some pages, so grouping is by baseline with
 * a tolerance derived from the median word height — the same idea as
 * `groupIntoRows` in `src/intake/layout.ts`, deliberately duplicated so this
 * service has no dependency on the app's build.
 */
function linesFromWords(words) {
  const placed = words
    .filter(word => word.text && word.text.trim() && word.bbox)
    .map(word => ({
      text: word.text.trim(),
      confidence: typeof word.confidence === 'number' ? Math.round(word.confidence * 10) / 10 : null,
      box: { x0: word.bbox.x0, y0: word.bbox.y0, x1: word.bbox.x1, y1: word.bbox.y1 },
    }));
  if (!placed.length) return [];

  const heights = placed.map(word => word.box.y1 - word.box.y0).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] || 12;
  const tolerance = Math.max(2, median * 0.6);

  const groups = [];
  for (const word of [...placed].sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)) {
    const centre = (word.box.y0 + word.box.y1) / 2;
    const group = groups.find(entry => Math.abs(entry.centre - centre) <= tolerance);
    if (group) {
      group.words.push(word);
      group.centre = (group.centre * (group.words.length - 1) + centre) / group.words.length;
    } else {
      groups.push({ centre, words: [word] });
    }
  }

  return groups
    .sort((a, b) => a.centre - b.centre)
    .map(group => {
      const ordered = [...group.words].sort((a, b) => a.box.x0 - b.box.x0);
      const withConfidence = ordered.filter(word => word.confidence !== null);
      return {
        text: ordered.map(word => word.text).join(' '),
        confidence: withConfidence.length
          ? Math.round((withConfidence.reduce((sum, word) => sum + word.confidence, 0) / withConfidence.length) * 10) / 10
          : null,
        box: {
          x0: Math.min(...ordered.map(word => word.box.x0)),
          y0: Math.min(...ordered.map(word => word.box.y0)),
          x1: Math.max(...ordered.map(word => word.box.x1)),
          y1: Math.max(...ordered.map(word => word.box.y1)),
        },
        words: ordered,
      };
    });
}

async function runTesseract(bytes, mimeType) {
  let Tesseract;
  try {
    // Optional dependency: only this service needs it.
    ({ default: Tesseract } = await import('tesseract.js'));
  } catch {
    throw Object.assign(new Error('tesseract.js is not installed in this service'), { status: 503 });
  }
  const { data } = await Tesseract.recognize(Buffer.from(bytes), LANG, { gzip: true });
  const lines = linesFromWords(data.words || []);
  return {
    pages: [
      {
        pageIndex: 0,
        text: lines.map(line => line.text).join('\n') || String(data.text || '').trim(),
        meanConfidence: typeof data.confidence === 'number' ? Math.round(data.confidence * 10) / 10 : null,
        lines,
      },
    ],
  };
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, engine: ENGINE, lang: LANG });
  if (req.method !== 'POST' || req.url !== '/ocr') return json(res, 404, { error: 'not found' });

  try {
    const body = JSON.parse(await readBody(req));
    if (!body || typeof body.base64 !== 'string' || !body.base64) {
      // A malformed request is permanent: retrying it cannot help.
      return json(res, 400, { error: 'base64 image required' });
    }
    const mimeType = String(body.mimeType || 'image/jpeg');
    if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(mimeType)) {
      return json(res, 415, { error: `unsupported mimeType ${mimeType}` });
    }
    const bytes = Buffer.from(body.base64, 'base64');

    if (ENGINE === 'echo') {
      // Deliberately returns the image size as "text": proves the wiring without
      // pretending to read anything.
      return json(res, 200, {
        pages: [{ pageIndex: 0, text: `echo ${bytes.length}`, meanConfidence: 100, lines: [] }],
      });
    }

    return json(res, 200, await runTesseract(bytes, mimeType));
  } catch (error) {
    console.error('[ocr-service]', error);
    // 503 tells the app "this is a service problem", which is diagnosed as
    // PROVIDER_UNAVAILABLE rather than as an unreadable document.
    return json(res, Number(error?.status) || 503, { error: String(error?.message || 'ocr failed').slice(0, 200) });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`[ocr-service] listening on 0.0.0.0:${PORT} engine=${ENGINE} lang=${LANG}`);
});
