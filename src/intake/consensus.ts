/**
 * src/intake/consensus.ts — two engines read the same digits differently. Now what?
 *
 * Never: average them, pick the more confident one silently, or concatenate the
 * texts. All three produce a number nobody printed.
 *
 * Instead: keep every candidate reading, count how many independent runs agree,
 * and let the agreement level drive the review state. Agreement between two
 * *different* engines on the same digits is real evidence; agreement between two
 * runs of the same engine on two preprocessing variants is weaker evidence (the
 * same mis-decode can repeat), so the two are counted separately.
 *
 * This is the piece that turns "the OCR was bad" into "row 3's quantity is '12'
 * per the primary engine and '17' per the fallback — please confirm".
 */

export interface CandidateReading {
  /** Which pipeline run produced it: engine@variant. */
  source: string;
  /** Distinct engine name, used to tell independent agreement from repeat runs. */
  engine: string;
  value: string | null;
}

export interface FieldConsensus {
  /** The agreed value, or null when agreement is insufficient. */
  value: string | null;
  /** Distinct engines that produced a non-null reading. */
  engineCount: number;
  /** Distinct values seen (normalized), with how many runs produced each. */
  tally: Array<{ value: string; runs: number; engines: string[] }>;
  /** `agreed` — every engine that read it agrees; `conflict` — they do not; `single` — one engine only; `missing` — nobody read it. */
  status: 'agreed' | 'conflict' | 'single' | 'missing';
  /** Arabic explanation for the reviewer, or null when agreement is clean. */
  noteAr: string | null;
}

/**
 * Comparison key for a reading.
 *
 * `1,250.50` and `1250.50` are the same amount, so grouping separators are removed
 * and Arabic-Indic digits are mapped to Latin. The decimal separator is NOT
 * removed — `12.5` and `125` are different amounts, and collapsing them would
 * manufacture agreement that does not exist.
 */
function key(value: string | null): string | null {
  if (value === null) return null;
  const normalized = value
    .trim()
    .replace(/[\u0660-\u0669]/g, char => String(char.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, char => String(char.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, '.')
    .replace(/\s+/g, '')
    .replace(/[٬,٬]/g, '');
  return normalized || null;
}

/**
 * Combine readings of one field.
 *
 * Rules, in order:
 *  - no non-null reading → `missing`
 *  - one distinct value, read by every engine → `agreed`
 *  - one distinct value, read by some engines only → `agreed` if at least two
 *    independent engines produced it, otherwise `single`
 *  - more than one distinct value → `conflict`, value null, every candidate kept
 */
export function reconcileField(readings: CandidateReading[]): FieldConsensus {
  const usable = readings.filter(reading => key(reading.value) !== null);
  if (!usable.length) {
    return { value: null, engineCount: 0, tally: [], status: 'missing', noteAr: null };
  }

  const byValue = new Map<string, { raw: string; runs: number; engines: Set<string> }>();
  for (const reading of usable) {
    const k = key(reading.value) as string;
    const existing = byValue.get(k);
    if (existing) {
      existing.runs += 1;
      existing.engines.add(reading.engine);
    } else {
      byValue.set(k, { raw: String(reading.value), runs: 1, engines: new Set([reading.engine]) });
    }
  }

  const tally = [...byValue.entries()]
    .map(([value, entry]) => ({ value, runs: entry.runs, engines: [...entry.engines].sort() }))
    .sort((a, b) => b.engines.length - a.engines.length || b.runs - a.runs || a.value.localeCompare(b.value));

  const distinctEngines = new Set(usable.map(reading => reading.engine));
  const engineCount = distinctEngines.size;

  if (tally.length === 1) {
    // Only a second INDEPENDENT engine can confirm a reading. One engine agreeing
    // with itself across two preprocessing variants is one opinion, not two — the
    // same mis-decode repeats happily.
    const agreed = tally[0].engines.length >= 2;
    return {
      value: byValue.get(tally[0].value)!.raw,
      engineCount,
      tally,
      status: agreed ? 'agreed' : 'single',
      noteAr: agreed ? null : 'قرأها محرك واحد فقط. راجعها قبل الحفظ.',
    };
  }

  return {
    value: null,
    engineCount,
    tally,
    status: 'conflict',
    noteAr: `اختلفت محركات القراءة في هذا الرقم (${tally.map(entry => `«${entry.value}»`).join(' / ')}). لم نختر أحدهما — أكّد الرقم الصحيح.`,
  };
}

/**
 * Reconcile a whole family of fields at once (totals, dates, invoice numbers).
 * Kept separate from `reconcileField` so a caller can reconcile only the fields it
 * cares about being certain of, e.g. skipping free-text descriptions.
 */
export function reconcileFields<K extends string>(
  readings: Record<K, CandidateReading[]>,
): Record<K, FieldConsensus> {
  const out = {} as Record<K, FieldConsensus>;
  for (const field of Object.keys(readings) as K[]) out[field] = reconcileField(readings[field]);
  return out;
}
