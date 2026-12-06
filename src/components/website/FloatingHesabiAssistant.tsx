import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Mail,
  RotateCcw,
  Send,
  Sparkles,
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

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
                  <span className="relative inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-text-on-brand shadow-xs">
                    <Bot className="size-5" aria-hidden="true" />
                    <span
                      className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-success ring-2 ring-surface-dark"
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0 text-start">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-bold text-text-on-dark">
                        {isAr ? 'مساعد Hesabi الذكي' : 'Hesabi AI Concierge'}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-600/20 px-2 py-0.5 text-[10px] font-semibold text-accent-yellow">
                        <Sparkles className="size-2.5" aria-hidden="true" />
                        <span>AI</span>
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-text-on-dark-muted">
                      {isAr
                        ? 'اسأل عن الخدمات، الأسعار، أو طريقة العمل'
                        : 'Ask about features, pricing, or workflows'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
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
      {!open && (
        <div className="fixed bottom-5 end-5 z-40">
          <Button
            variant="dark"
            size="lg"
            onClick={() => setOpen(true)}
            aria-label={isAr ? 'فتح مساعد Hesabi الذكي' : 'Open Hesabi AI Assistant'}
            aria-expanded={open}
            className="rounded-full border border-border-dark-subtle ps-2.5 pe-4 py-2 shadow-lg hover:bg-surface-sunken gap-2.5"
          >
            <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-text-on-brand">
              <Bot className="size-4.5" aria-hidden="true" />
              <span
                className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-success ring-2 ring-surface-dark"
                aria-hidden="true"
              />
            </span>
            <span className="flex flex-col items-start text-start leading-tight">
              <span className="text-xs font-bold text-text-on-dark">
                {isAr ? 'اسأل مساعد Hesabi' : 'Ask Hesabi AI'}
              </span>
              <span className="text-[10px] font-medium text-accent-yellow">
                {isAr ? 'الخدمات والأسعار الفورية' : 'Features & instant pricing'}
              </span>
            </span>
          </Button>
        </div>
      )}
    </div>
  );
};
