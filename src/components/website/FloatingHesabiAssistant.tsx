import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Mail,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  answerHesabiQuestion,
  type HesabiPublicAction,
} from '../../agent/public/hesabiKnowledge';
import { brandConfig } from '../../config/brand';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { Button, Textarea } from '../ui';

interface PublicChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly suggestions?: readonly string[];
  readonly action?: HesabiPublicAction;
}

const HESABI_AI_LOGO = `${import.meta.env.BASE_URL || '/'}assets/hesabi-ai-logo.png`;

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Plays a refined, welcoming 3-note ascending chime via Web Audio API when
 * the floating assistant opens. Runs inside the click gesture so browser
 * autoplay policies permit playback with zero external audio assets.
 */
function playChatOpenChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const notes: ReadonlyArray<{ freq: number; start: number; duration: number; gain: number }> = [
      { freq: 587.33, start: 0, duration: 0.16, gain: 0.055 }, // D5
      { freq: 739.99, start: 0.075, duration: 0.18, gain: 0.06 }, // F#5
      { freq: 880.0, start: 0.15, duration: 0.28, gain: 0.065 }, // A5
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      // Gentle octave shimmer for a warm, glassy tone
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(n.freq * 2, now + n.start);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.18, now + n.start);

      gainNode.gain.setValueAtTime(0.0001, now + n.start);
      gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.014);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      osc.connect(gainNode);
      sub.connect(subGain);
      subGain.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + n.start);
      sub.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
      sub.stop(now + n.start + n.duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore audio errors when Web Audio is unavailable or blocked.
  }
}

/** Renders inline `**bold**` segments safely without innerHTML. */
function renderInlineBold(line: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-bold text-text-heading">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const FormattedReply: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-text-body text-start">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" aria-hidden="true" />;
        }
        if (trimmed.startsWith('• ') || trimmed.startsWith('- ')) {
          return (
            <div key={idx} className="flex items-start gap-2 ps-1">
              <span
                className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-600"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="min-w-0">
            {renderInlineBold(trimmed)}
          </p>
        );
      })}
    </div>
  );
};

export const FloatingHesabiAssistant: React.FC = () => {
  const { locale, dir, isRtl } = useLocale();
  const { navigate } = useRouter();
  const shouldReduceMotion = useReducedMotion();

  const [open, setOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [messages, setMessages] = useState<PublicChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const isAr = locale === 'ar';

  const starterPrompts = isAr
    ? [
        'إيه الخدمات اللي بيوفرها Hesabi؟',
        'إيه هي الباقات والأسعار؟',
        'الذكاء الاصطناعي بيشتغل إزاي؟',
        'مناسب لشركة توزيع أو مخزن؟',
      ]
    : [
        'What services does Hesabi provide?',
        'What are the pricing plans?',
        'How does the AI assistant work?',
        'Is it right for my warehouse?',
      ];

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ behavior: shouldReduceMotion ? 'auto' : 'smooth', block: 'end' });
  }, [messages, sending, open, shouldReduceMotion]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 80);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const userMsg: PublicChatMessage = {
      id: makeId(),
      role: 'user',
      text: trimmed,
    };

    const historySnapshot = messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/public/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          locale,
          history: historySnapshot,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('fallback');
      }

      const data = (await res.json()) as {
        success?: boolean;
        reply?: string;
        suggestions?: string[];
        action?: HesabiPublicAction;
      };

      if (!data.success || !data.reply) {
        throw new Error('fallback');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          text: data.reply!,
          suggestions: data.suggestions,
          action: data.action,
        },
      ]);
    } catch {
      // Seamless local knowledge fallback when offline or in static preview builds.
      const fallback = answerHesabiQuestion(trimmed, locale);
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          text: fallback.reply,
          suggestions: fallback.suggestions,
          action: fallback.action,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleAction = (action: HesabiPublicAction) => {
    if (action.external) {
      window.open(action.href, '_blank', 'noopener,noreferrer');
      return;
    }
    navigate(action.href);
    if (window.innerWidth < 640) {
      setOpen(false);
    }
  };

  const handleOpenChat = () => {
    if (soundEnabled) {
      playChatOpenChime();
    }
    setOpen(true);
  };

  const handleReset = () => {
    setMessages([]);
    setInput('');
    inputRef.current?.focus();
  };

  const contactHref = brandConfig.contact.whatsapp
    ? `https://wa.me/${brandConfig.contact.whatsapp.replace(/[^\d]/g, '')}`
    : brandConfig.contact.email
      ? `mailto:${brandConfig.contact.email}`
      : null;

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <div dir={dir}>
      {/* Floating Chat Window */}
      <AnimatePresence>
        {open && (
          <motion.section
            role="dialog"
            aria-modal="false"
            aria-label={isAr ? 'مساعد Hesabi الذكي' : 'Hesabi AI Assistant'}
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-5 sm:end-5 sm:w-96 z-50 flex flex-col overflow-hidden rounded-2xl border border-border-default bg-surface-card shadow-lg"
          >
            {/* Header */}
            <div className="bg-surface-dark text-text-on-dark px-4 py-3.5 border-b border-border-dark-subtle">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="relative inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-card/10 p-0.5 shadow-xs ring-1 ring-border-dark-subtle">
                    <img
                      src={HESABI_AI_LOGO}
                      alt="Hesabi"
                      className="size-full rounded-lg object-cover"
                    />
                    <span
                      className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-success ring-2 ring-surface-dark"
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0 text-start">
                    <h2 className="truncate text-sm font-bold text-text-on-dark">
                      {isAr ? 'مساعد Hesabi الذكي' : 'Hesabi AI Concierge'}
                    </h2>
                    <p className="truncate text-[11px] text-text-on-dark-muted">
                      {isAr
                        ? 'اسأل عن الخدمات، الأسعار، أو طريقة العمل'
                        : 'Ask about features, pricing, or workflows'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    aria-label={
                      soundEnabled
                        ? isAr
                          ? 'كتم صوت المساعد'
                          : 'Mute assistant sound'
                        : isAr
                          ? 'تفعيل صوت المساعد'
                          : 'Enable assistant sound'
                    }
                    title={
                      soundEnabled
                        ? isAr
                          ? 'كتم الصوت'
                          : 'Mute sound'
                        : isAr
                          ? 'تفعيل الصوت'
                          : 'Unmute sound'
                    }
                    className="text-text-on-dark-muted hover:text-text-on-dark hover:bg-surface-card/10"
                  >
                    {soundEnabled ? (
                      <Volume2 className="size-4" aria-hidden="true" />
                    ) : (
                      <VolumeX className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                  {messages.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={handleReset}
                      aria-label={isAr ? 'بدء محادثة جديدة' : 'Reset conversation'}
                      title={isAr ? 'محادثة جديدة' : 'New chat'}
                      className="text-text-on-dark-muted hover:text-text-on-dark hover:bg-surface-card/10"
                    >
                      <RotateCcw className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setOpen(false)}
                    aria-label={isAr ? 'إغلاق المساعد' : 'Close assistant'}
                    className="text-text-on-dark-muted hover:text-text-on-dark hover:bg-surface-card/10"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Transcript */}
            <div className="h-80 sm:h-96 overflow-y-auto bg-surface-page p-4 space-y-3">
              {/* Welcome Card */}
              <div className="rounded-xl border border-border-default bg-surface-cream p-3.5 space-y-2.5 text-start">
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-6 items-center justify-center rounded-md bg-brand-50 text-brand-600">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                  </span>
                  <p className="text-xs font-bold text-text-heading">
                    {isAr ? 'أهلاً بك في Hesabi' : 'Welcome to Hesabi'}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-text-body">
                  {isAr
                    ? 'أنا هنا أساعدك تتعرف على منصة Hesabi، المميزات وإدارة المخزون والفواتير، تفاصيل الباقات والأسعار، أو إزاي تبدأ متجرك.'
                    : 'I can help you explore Hesabi’s inventory & invoice features, pricing plans, AI safety model, or how to get started.'}
                </p>
              </div>

              {/* Starter Prompts when empty */}
              {messages.length === 0 && (
                <div className="space-y-1.5 text-start">
                  <p className="text-[11px] font-semibold text-text-muted px-0.5">
                    {isAr ? 'أسئلة شائعة للبدء:' : 'Quick topics:'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {starterPrompts.map((prompt) => (
                      <Button
                        key={prompt}
                        variant="outline"
                        size="sm"
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-full text-xs font-medium h-auto py-1.5 px-3 text-start whitespace-normal"
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages */}
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1.5 ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={
                      msg.role === 'user'
                        ? 'max-w-[85%] rounded-2xl rounded-ee-xs bg-brand-600 px-3.5 py-2.5 text-xs leading-relaxed text-text-on-brand shadow-xs text-start'
                        : 'max-w-[92%] rounded-2xl rounded-es-xs border border-border-default bg-surface-card px-3.5 py-3 shadow-xs text-start space-y-2.5'
                    }
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    ) : (
                      <>
                        <FormattedReply text={msg.text} />
                        {msg.action && (
                          <div className="pt-1 border-t border-border-default">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleAction(msg.action!)}
                              icon={
                                <ArrowUpRight
                                  className="size-3.5 rtl-flip"
                                  aria-hidden="true"
                                />
                              }
                              iconPosition="end"
                              className="w-full justify-between"
                            >
                              {msg.action.label}
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}

              {/* Typing Indicator */}
              {sending && (
                <div className="flex items-start">
                  <div
                    className="inline-flex items-center gap-1.5 rounded-2xl rounded-es-xs border border-border-default bg-surface-card px-3.5 py-2.5 shadow-xs"
                    aria-label={isAr ? 'جاري الكتابة...' : 'Typing...'}
                  >
                    <span className="size-1.5 rounded-full bg-brand-600 animate-pulse" />
                    <span className="size-1.5 rounded-full bg-brand-500 animate-pulse" />
                    <span className="size-1.5 rounded-full bg-text-muted animate-pulse" />
                  </div>
                </div>
              )}

              {/* Contextual follow-up chips */}
              {!sending &&
                lastAssistantMsg?.suggestions &&
                lastAssistantMsg.suggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {lastAssistantMsg.suggestions.map((chip) => (
                      <Button
                        key={chip}
                        variant="outline"
                        size="sm"
                        onClick={() => void sendMessage(chip)}
                        className="rounded-full text-[11px] font-medium h-auto py-1 px-2.5 text-start whitespace-normal"
                      >
                        {chip}
                      </Button>
                    ))}
                  </div>
                )}

              <div ref={endRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="border-t border-border-default bg-surface-card p-3 space-y-2"
            >
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Textarea
                    ref={inputRef}
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage(input);
                      }
                    }}
                    placeholder={
                      isAr
                        ? 'اكتب سؤالك عن Hesabi أو الأسعار...'
                        : 'Ask about Hesabi or pricing...'
                    }
                    aria-label={isAr ? 'رسالتك لمساعد Hesabi' : 'Message Hesabi AI'}
                    className="resize-none max-h-24 py-2 text-xs"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  iconOnly
                  disabled={sending || !input.trim()}
                  aria-label={isAr ? 'إرسال' : 'Send'}
                  className="shrink-0 rounded-xl"
                >
                  <Send
                    className={`size-4 ${isRtl ? 'rtl-flip' : ''}`}
                    aria-hidden="true"
                  />
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-text-muted">
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => navigate('/signup')}
                  icon={<ArrowUpRight className="size-3.5 rtl-flip" aria-hidden="true" />}
                  iconPosition="end"
                  className="text-xs font-semibold text-brand-600 hover:text-brand-700 no-underline hover:underline"
                >
                  {isAr ? 'ابدأ تجربتك المجانية' : 'Start free trial'}
                </Button>
                {contactHref && (
                  <a
                    href={contactHref}
                    target={brandConfig.contact.whatsapp ? '_blank' : undefined}
                    rel={brandConfig.contact.whatsapp ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center gap-1 hover:text-text-heading transition-colors"
                  >
                    <Mail className="size-3" aria-hidden="true" />
                    <span>{isAr ? 'تواصل مع المبيعات' : 'Contact sales'}</span>
                  </a>
                )}
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Floating Launcher Pill */}
      <AnimatePresence>
        {!open && (
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.94 }}
            animate={
              shouldReduceMotion
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    y: [0, -5, 0],
                    scale: 1,
                  }
            }
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.94 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : {
                    opacity: { duration: 0.2 },
                    scale: { duration: 0.2 },
                    y: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' },
                  }
            }
            whileHover={shouldReduceMotion ? undefined : { y: -3, scale: 1.02 }}
            whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
            className="fixed bottom-5 end-5 z-40"
          >
            {/* Ambient floating shadow underneath */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-4 -bottom-1.5 h-3 rounded-full bg-surface-sunken/30 blur-md"
            />
            <Button
              variant="dark"
              size="lg"
              onClick={handleOpenChat}
              aria-label={isAr ? 'فتح مساعد Hesabi الذكي' : 'Open Hesabi AI Assistant'}
              aria-expanded={open}
              className="relative rounded-2xl border border-border-dark-subtle bg-surface-dark/95 backdrop-blur-md ps-2 pe-4 py-2 shadow-lg ring-1 ring-brand-500/25 hover:bg-surface-sunken hover:ring-brand-500/45 gap-3"
            >
              <span className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-xl shadow-sm ring-1 ring-surface-card/15">
                <img
                  src={HESABI_AI_LOGO}
                  alt=""
                  aria-hidden="true"
                  className="size-full rounded-xl object-cover"
                />
                <span
                  className="absolute -top-1 -end-1 flex size-3"
                  aria-hidden="true"
                >
                  <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-75 animate-ping" />
                  <span className="relative inline-flex size-3 rounded-full bg-success ring-2 ring-surface-dark" />
                </span>
              </span>
              <span className="flex flex-col items-start text-start leading-tight">
                <span className="text-xs font-bold text-text-on-dark">
                  {isAr ? 'اسأل مساعد Hesabi' : 'Ask Hesabi AI'}
                </span>
                <span className="text-[11px] font-medium text-accent-yellow">
                  {isAr ? 'الخدمات والأسعار الفورية' : 'Features & instant pricing'}
                </span>
              </span>
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
