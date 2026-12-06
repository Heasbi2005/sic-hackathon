/**
 * src/components/agent/AgentMessageContent.tsx — structured, emoji-free
 * rich formatter for assistant replies.
 *
 * Strips decorative Unicode emojis/pictographs as defense-in-depth and renders
 * headings, bulleted/numbered lists, callouts, markdown tables, inline bold,
 * code spans, and semantic status tags cleanly without dangerouslySetInnerHTML.
 */

import React from 'react';

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FA}\uFE0F]/gu;

const STATUS_BADGE_STYLES: Record<string, string> = {
  عاجل: 'border-rose-200 bg-rose-50 text-rose-700',
  urgent: 'border-rose-200 bg-rose-50 text-rose-700',
  'تحت الحد': 'border-amber-200 bg-amber-50 text-amber-800',
  'low stock': 'border-amber-200 bg-amber-50 text-amber-800',
  قريب: 'border-amber-200 bg-amber-50 text-amber-800',
  soon: 'border-amber-200 bg-amber-50 text-amber-800',
  طبيعي: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  normal: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

/** Removes decorative emoji characters while preserving Arabic, Latin, numbers, and punctuation. */
export function stripDecorativeEmojis(raw: string): string {
  return raw
    .replace(EMOJI_RE, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'bulletList'; items: string[] }
  | { kind: 'orderedList'; items: Array<{ marker: string; text: string }> }
  | { kind: 'blockquote'; lines: string[] }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'paragraph'; lines: string[] };

const BULLET_RE = /^(?:[-•]|\*(?!\*))\s+(.+)$/;
const ORDERED_RE = /^([0-9٠-٩]+)[.)]\s+(.+)$/;
const HEADING_RE = /^#{1,4}\s+(.+)$/;
const STANDALONE_BOLD_RE = /^\*\*([^*]+)\*\*:?$/;
const STANDALONE_EMPHASIS_RE = /^\*([^*]+)\*:?$/;
const QUOTE_RE = /^>\s?(.*)$/;
const TABLE_ROW_RE = /^\|(.+)\|$/;
const TABLE_SEP_RE = /^\|[\s:-]+(?:\|[\s:-]+)*\|$/;

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

function extractHeadingText(line: string): string | null {
  const h = line.match(HEADING_RE);
  if (h) return h[1].trim();
  const b = line.match(STANDALONE_BOLD_RE);
  if (b && b[1].trim().length <= 80) return b[1].trim();
  const e = line.match(STANDALONE_EMPHASIS_RE);
  if (e && e[1].trim().length <= 80) return e[1].trim();
  return null;
}

function parseBlocks(text: string): Block[] {
  const lines = text.split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown pipe table (header + separator + optional body rows)
    if (
      TABLE_ROW_RE.test(trimmed) &&
      i + 1 < lines.length &&
      TABLE_SEP_RE.test(lines[i + 1].trim())
    ) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && TABLE_ROW_RE.test(lines[i].trim())) {
        rows.push(splitTableCells(lines[i].trim()));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    const heading = extractHeadingText(trimmed);
    if (heading) {
      blocks.push({ kind: 'heading', text: heading });
      i++;
      continue;
    }

    if (QUOTE_RE.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(QUOTE_RE);
        if (!m) break;
        if (m[1].trim()) quoteLines.push(m[1].trim());
        i++;
      }
      if (quoteLines.length > 0) blocks.push({ kind: 'blockquote', lines: quoteLines });
      continue;
    }

    if (BULLET_RE.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(BULLET_RE);
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({ kind: 'bulletList', items });
      continue;
    }

    if (ORDERED_RE.test(trimmed)) {
      const items: Array<{ marker: string; text: string }> = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(ORDERED_RE);
        if (!m) break;
        items.push({ marker: m[1], text: m[2].trim() });
        i++;
      }
      blocks.push({ kind: 'orderedList', items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        extractHeadingText(cur) !== null ||
        BULLET_RE.test(cur) ||
        ORDERED_RE.test(cur) ||
        QUOTE_RE.test(cur) ||
        (TABLE_ROW_RE.test(cur) && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1].trim()))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) blocks.push({ kind: 'paragraph', lines: paraLines });
  }

  return blocks;
}

const INLINE_TOKEN_RE = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\])/g;

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="mx-0.5 rounded-md border border-slate-200/80 bg-slate-100/80 px-1.5 py-0.5 font-mono text-[12px] text-slate-800 ltr-isolate"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(1, -1)}
        </strong>
      );
    }

    if (part.startsWith('[') && part.endsWith(']') && part.length > 2) {
      const label = part.slice(1, -1).trim();
      const badgeStyle = STATUS_BADGE_STYLES[label.toLowerCase()];
      if (badgeStyle) {
        return (
          <span
            key={idx}
            className={`mx-0.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle}`}
          >
            {label}
          </span>
        );
      }
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const AgentMessageContent: React.FC<{ readonly text: string }> = ({ text }) => {
  const cleaned = stripDecorativeEmojis(text);
  const blocks = parseBlocks(cleaned);

  if (blocks.length === 0) return null;

  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-slate-700">
      {blocks.map((block, idx) => {
        switch (block.kind) {
          case 'heading':
            return (
              <div
                key={idx}
                className={`text-[13px] font-bold tracking-tight text-slate-900 ${
                  idx > 0 ? 'border-t border-slate-100 pt-2' : ''
                }`}
              >
                {renderInline(block.text)}
              </div>
            );

          case 'bulletList':
            return (
              <ul key={idx} className="space-y-1.5">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5">
                    <span
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-teal-600/80"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 leading-relaxed">{renderInline(item)}</span>
                  </li>
                ))}
              </ul>
            );

          case 'orderedList':
            return (
              <ol key={idx} className="space-y-1.5">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-teal-200/80 bg-teal-50 px-1 text-[11px] font-bold text-teal-700 tabular-nums">
                      {item.marker}
                    </span>
                    <span className="min-w-0 flex-1 leading-relaxed">{renderInline(item.text)}</span>
                  </li>
                ))}
              </ol>
            );

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="rounded-e-xl border-s-2 border-indigo-400 bg-indigo-50/50 px-3 py-2 text-xs leading-relaxed text-slate-700"
              >
                {block.lines.map((line, lineIdx) => (
                  <p key={lineIdx}>{renderInline(line)}</p>
                ))}
              </blockquote>
            );

          case 'table':
            return (
              <div key={idx} className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/40">
                <table className="min-w-full text-start text-xs">
                  <thead className="bg-slate-100/80 text-slate-700">
                    <tr>
                      {block.headers.map((h, hIdx) => (
                        <th key={hIdx} className="whitespace-nowrap px-3 py-2 font-semibold">
                          {renderInline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 bg-white">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {block.headers.map((_, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 text-slate-700">
                            {renderInline(row[cIdx] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'paragraph':
            return (
              <p key={idx} className="leading-relaxed">
                {block.lines.map((line, lineIdx) => (
                  <React.Fragment key={lineIdx}>
                    {lineIdx > 0 && <br />}
                    {renderInline(line)}
                  </React.Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
};
