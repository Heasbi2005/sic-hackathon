import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  answerHesabiQuestion,
  buildHesabiSystemPrompt,
} from '../../src/agent/public/hesabiKnowledge.ts';
import { handlePublicAssistant } from '../../src/api/agent/publicAssistant.ts';
import { handleApi } from '../../server/supabase/api.ts';

describe('Hesabi public knowledge engine', () => {
  it('answers Arabic pricing questions with accurate plan names, discounted EGP prices, and 20% note', () => {
    const res = answerHesabiQuestion('إيه هي الأسعار والباقات عندكم؟', 'ar');
    assert.match(res.reply, /البداية/);
    assert.match(res.reply, /النمو/);
    assert.match(res.reply, /الأعمال/);
    assert.match(res.reply, /المؤسسات/);
    assert.match(res.reply, /20%/);
    assert.match(res.reply, /239|299/);
    assert.ok(res.suggestions.length >= 2);
    assert.equal(res.action?.href, '/#pricing');
  });

  it('answers English service overview questions with core Hesabi modules', () => {
    const res = answerHesabiQuestion('What services does Hesabi provide?', 'en');
    assert.match(res.reply, /Inventory/i);
    assert.match(res.reply, /FEFO/i);
    assert.match(res.reply, /AI Assistant/i);
    assert.equal(res.action?.href, '/#features');
  });

  it('explains human-in-the-loop AI safety and kill switch', () => {
    const res = answerHesabiQuestion('هل الذكاء الاصطناعي بينفذ التعديلات لوحده؟', 'ar');
    assert.match(res.reply, /موافق/);
    assert.match(res.reply, /Kill Switch/i);
    assert.equal(res.action?.href, '/#ai-intelligence');
  });

  it('politely redirects private store queries to login', () => {
    const res = answerHesabiQuestion('اعرض لي مخزوني وفواتيري الحالية', 'ar');
    assert.match(res.reply, /تسجيل الدخول/);
    assert.equal(res.action?.href, '/login');
  });

  it('embeds live plan numbers inside the LLM system prompt', () => {
    const promptAr = buildHesabiSystemPrompt('ar');
    assert.match(promptAr, /Hesabi/);
    assert.match(promptAr, /1,299|1299/);
    assert.match(promptAr, /FEFO/);

    const promptEn = buildHesabiSystemPrompt('en');
    assert.match(promptEn, /Starter/);
    assert.match(promptEn, /Business/);
    assert.match(promptEn, /Postgres Row-Level Security/);
  });
});

describe('POST /api/public/assistant endpoint', () => {
  it('returns grounded knowledge response in keyless deterministic mode', async () => {
    const req = new Request('http://localhost:3000/api/public/assistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'بكام الباقات؟',
        locale: 'ar',
        history: [{ role: 'user', text: 'اهلا' }],
      }),
    });

    const res = await handlePublicAssistant(req, { AGENT_MODEL_PROVIDER: 'deterministic' });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      success: boolean;
      mode: string;
      reply: string;
      suggestions: string[];
      action?: { href: string };
    };
    assert.equal(data.success, true);
    assert.equal(data.mode, 'knowledge');
    assert.match(data.reply, /البداية/);
    assert.ok(Array.isArray(data.suggestions) && data.suggestions.length > 0);
    assert.equal(data.action?.href, '/#pricing');
  });

  it('rejects empty messages and non-POST methods cleanly', async () => {
    const getRes = await handlePublicAssistant(
      new Request('http://localhost:3000/api/public/assistant', { method: 'GET' }),
      {},
    );
    assert.equal(getRes.status, 405);

    const emptyRes = await handlePublicAssistant(
      new Request('http://localhost:3000/api/public/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: '   ', locale: 'ar' }),
      }),
      {},
    );
    assert.equal(emptyRes.status, 400);
  });

  it('is accessible through handleApi without login or Supabase env vars', async () => {
    const req = new Request('http://localhost:3000/api/public/assistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'What are the pricing plans?',
        locale: 'en',
      }),
    });

    const res = await handleApi(req, { AGENT_MODEL_PROVIDER: 'deterministic' }, '/api/public/assistant');
    assert.equal(res.status, 200);
    const data = (await res.json()) as { success: boolean; reply: string };
    assert.equal(data.success, true);
    assert.match(data.reply, /Starter/);
    assert.match(data.reply, /Business/);
  });
});
