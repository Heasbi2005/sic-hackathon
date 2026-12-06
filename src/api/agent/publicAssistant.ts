/**
 * src/api/agent/publicAssistant.ts — Public pre-login AI Concierge endpoint
 * (`POST /api/public/assistant`) for the Hesabi homepage.
 *
 * Uses the configured LLM provider (Gemini or Grok) with a grounded Hesabi
 * product & pricing system prompt, and falls back deterministically to
 * `answerHesabiQuestion()` when keyless or on provider error so visitors
 * always get accurate, fast answers.
 */

import { generateText, type LanguageModel } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  answerHesabiQuestion,
  buildHesabiSystemPrompt,
  type HesabiPublicReply,
} from '../../agent/public/hesabiKnowledge.ts';
import type { Locale } from '../../i18n/dictionary.ts';

export interface PublicAssistantTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

export interface PublicAssistantRequest {
  readonly message: string;
  readonly locale?: Locale;
  readonly history?: readonly PublicAssistantTurn[];
}

export interface PublicAssistantResponse extends HesabiPublicReply {
  readonly success: true;
  readonly mode: 'live' | 'knowledge';
}

// Lightweight per-IP sliding window rate limiter (30 requests / 60s).
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const ipBuckets = new Map<string, number[]>();

function isRateLimited(clientKey: string, now = Date.now()): boolean {
  const prev = ipBuckets.get(clientKey) ?? [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    ipBuckets.set(clientKey, recent);
    return true;
  }
  recent.push(now);
  ipBuckets.set(clientKey, recent);
  if (ipBuckets.size > 1000) {
    for (const [key, list] of ipBuckets.entries()) {
      if (list.every((ts) => now - ts >= RATE_WINDOW_MS)) ipBuckets.delete(key);
    }
  }
  return false;
}

function resolveLiveModel(env: Record<string, string | undefined>): LanguageModel | null {
  const explicit = (env.AGENT_MODEL_PROVIDER || '').trim().toLowerCase();
  if (explicit === 'deterministic') return null;

  const geminiKey = (env.GOOGLE_GENERATIVE_AI_API_KEY || env.GEMINI_API_KEY || '').trim();
  const xaiKey = (env.XAI_API_KEY || env.GROK_API_KEY || '').trim();

  if (explicit === 'gemini' || (!explicit && geminiKey)) {
    if (!geminiKey) return null;
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    return (google as unknown as (id: string) => LanguageModel)(
      env.GEMINI_MODEL_ID || env.AGENT_MODEL_ID || 'gemini-2.5-flash',
    );
  }

  if (explicit === 'grok' || (!explicit && xaiKey)) {
    if (!xaiKey) return null;
    const xai = createOpenAICompatible({
      name: 'xai',
      baseURL: env.XAI_BASE_URL || 'https://api.x.ai/v1',
      apiKey: xaiKey,
    });
    return xai(env.GROK_MODEL_ID || env.AGENT_MODEL_ID || 'grok-4-fast');
  }

  return null;
}

function sanitizeHistory(raw: unknown): PublicAssistantTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: PublicAssistantTurn[] = [];
  for (const item of raw.slice(-8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'assistant' ? 'assistant' : rec.role === 'user' ? 'user' : null;
    const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 1200) : '';
    if (role && text) out.push({ role, text });
  }
  return out;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export async function handlePublicAssistant(
  request: Request,
  env: Record<string, string | undefined>,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  const clientIp =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'local';
  if (isRateLimited(clientIp)) {
    return jsonResponse(
      {
        success: false,
        error: 'تم تجاوز الحد المسموح من الطلبات مؤقتاً — حاول مرة أخرى بعد دقيقة.',
      },
      429,
    );
  }

  let parsed: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return jsonResponse({ success: false, error: 'Invalid request body' }, 400);
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const message = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  if (!message) {
    return jsonResponse({ success: false, error: 'الرسالة مطلوبة.' }, 400);
  }
  if (message.length > 1000) {
    return jsonResponse(
      { success: false, error: 'الرسالة طويلة جداً (الحد الأقصى 1000 حرف).' },
      400,
    );
  }

  const locale: Locale = parsed.locale === 'en' ? 'en' : 'ar';
  const history = sanitizeHistory(parsed.history);

  // Deterministic baseline provides contextual chips & navigation CTA either way.
  const knowledge = answerHesabiQuestion(message, locale);
  const liveModel = resolveLiveModel(env);

  if (liveModel) {
    try {
      const timeoutMs = Number(env.PUBLIC_ASSISTANT_TIMEOUT_MS || 15000);
      const result = await generateText({
        model: liveModel,
        system: buildHesabiSystemPrompt(locale),
        messages: [
          ...history.map((turn) => ({
            role: turn.role,
            content: turn.text,
          })),
          { role: 'user' as const, content: message },
        ],
        temperature: 0.25,
        abortSignal: AbortSignal.timeout(
          Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 15000,
        ),
      });

      const text = String(result.text ?? '').trim();
      if (text) {
        const payload: PublicAssistantResponse = {
          success: true,
          mode: 'live',
          reply: text,
          suggestions: knowledge.suggestions,
          ...(knowledge.action ? { action: knowledge.action } : {}),
        };
        return jsonResponse(payload, 200);
      }
    } catch {
      // Fall through cleanly to the grounded deterministic knowledge engine.
    }
  }

  const payload: PublicAssistantResponse = {
    success: true,
    mode: 'knowledge',
    reply: knowledge.reply,
    suggestions: knowledge.suggestions,
    ...(knowledge.action ? { action: knowledge.action } : {}),
  };
  return jsonResponse(payload, 200);
}
