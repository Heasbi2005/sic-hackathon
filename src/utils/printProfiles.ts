/**
 * Central print/PDF page profiles for V-Inventory.
 *
 * No page or component should invent its own PDF dimensions. New print flows
 * must select one of these profiles and let the PDF engine resolve the final
 * capture width and (for thermal rolls) the content-based page height.
 */

export type PrintProfileName =
  | 'A4'
  | 'STANDARD_WIDE'
  | 'AUTO_WIDE'
  | 'THERMAL_80'
  | 'THERMAL_58';

/** Kept only while old saved integrations/callers migrate to profile names. */
export type LegacyPrintFormat = 'a4' | 'thermal';

export interface PrintProfileDefinition {
  name: PrintProfileName;
  pageWidthMm: number;
  pageHeightMm: number | null;
  marginMm: number;
  thermal: boolean;
  orientation: 'portrait' | 'landscape';
  cssClass: string;
}

export interface ResolvedPrintProfile extends PrintProfileDefinition {
  contentWidthMm: number;
  renderWidthPx: number;
}

const MM_PER_INCH = 25.4;
const CSS_PX_PER_INCH = 96;
const LEGAL_LANDSCAPE_WIDTH_MM = 355.6;
const LEGAL_LANDSCAPE_HEIGHT_MM = 215.9;
const MAX_SAFE_WIDE_PAGE_MM = 508;

export const V_INVENTORY_PRINT_PROFILES: Readonly<
  Record<PrintProfileName, PrintProfileDefinition>
> = Object.freeze({
  A4: Object.freeze({
    name: 'A4',
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginMm: 10,
    thermal: false,
    orientation: 'portrait',
    cssClass: 'vprint-profile-a4',
  }),
  STANDARD_WIDE: Object.freeze({
    name: 'STANDARD_WIDE',
    pageWidthMm: LEGAL_LANDSCAPE_WIDTH_MM,
    pageHeightMm: LEGAL_LANDSCAPE_HEIGHT_MM,
    marginMm: 9,
    thermal: false,
    orientation: 'landscape',
    cssClass: 'vprint-profile-standard-wide',
  }),
  AUTO_WIDE: Object.freeze({
    name: 'AUTO_WIDE',
    pageWidthMm: LEGAL_LANDSCAPE_WIDTH_MM,
    pageHeightMm: LEGAL_LANDSCAPE_HEIGHT_MM,
    marginMm: 8,
    thermal: false,
    orientation: 'landscape',
    cssClass: 'vprint-profile-auto-wide',
  }),
  THERMAL_80: Object.freeze({
    name: 'THERMAL_80',
    pageWidthMm: 80,
    pageHeightMm: null,
    marginMm: 3,
    thermal: true,
    orientation: 'portrait',
    cssClass: 'vprint-profile-thermal-80',
  }),
  THERMAL_58: Object.freeze({
    name: 'THERMAL_58',
    pageWidthMm: 58,
    pageHeightMm: null,
    marginMm: 2,
    thermal: true,
    orientation: 'portrait',
    cssClass: 'vprint-profile-thermal-58',
  }),
});

export function mmToCssPixels(mm: number): number {
  return (mm / MM_PER_INCH) * CSS_PX_PER_INCH;
}

export function cssPixelsToMm(px: number): number {
  return (px / CSS_PX_PER_INCH) * MM_PER_INCH;
}

export function resolvePrintProfileName(input?: {
  profile?: PrintProfileName;
  format?: LegacyPrintFormat;
  columnCount?: number;
}): PrintProfileName {
  if (input?.profile && V_INVENTORY_PRINT_PROFILES[input.profile]) return input.profile;
  if (input?.format === 'thermal') return 'THERMAL_80';

  // Legacy "a4" now means the safe V-Inventory business-document default.
  // It intentionally does not resolve back to an A4 page.
  if (input?.format === 'a4') return 'STANDARD_WIDE';
  if ((input?.columnCount || 0) > 8) return 'AUTO_WIDE';
  return 'STANDARD_WIDE';
}

export function calculateAutoWidePageWidthMm(
  columnCount = 0,
  intrinsicContentWidthPx = 0,
  marginMm = V_INVENTORY_PRINT_PROFILES.AUTO_WIDE.marginMm
): number {
  const extraColumns = Math.max(0, columnCount - 8);
  const widthForColumns = LEGAL_LANDSCAPE_WIDTH_MM + extraColumns * 24;
  const widthForContent =
    intrinsicContentWidthPx > 0
      ? cssPixelsToMm(intrinsicContentWidthPx) + marginMm * 2
      : LEGAL_LANDSCAPE_WIDTH_MM;

  return Math.round(
    Math.min(
      MAX_SAFE_WIDE_PAGE_MM,
      Math.max(LEGAL_LANDSCAPE_WIDTH_MM, widthForColumns, widthForContent)
    ) * 10
  ) / 10;
}

export function resolvePrintProfile(
  name: PrintProfileName,
  options?: { columnCount?: number; intrinsicContentWidthPx?: number; marginMm?: number }
): ResolvedPrintProfile {
  const base = V_INVENTORY_PRINT_PROFILES[name];
  const marginMm = Math.max(0, options?.marginMm ?? base.marginMm);
  const pageWidthMm =
    name === 'AUTO_WIDE'
      ? calculateAutoWidePageWidthMm(
          options?.columnCount,
          options?.intrinsicContentWidthPx,
          marginMm
        )
      : base.pageWidthMm;
  const contentWidthMm = Math.max(10, pageWidthMm - marginMm * 2);

  return {
    ...base,
    pageWidthMm,
    marginMm,
    contentWidthMm,
    renderWidthPx: Math.max(180, Math.floor(mmToCssPixels(contentWidthMm))),
  };
}

export function calculateThermalPageHeightMm(
  contentHeightPx: number,
  profile: ResolvedPrintProfile
): number {
  if (!profile.thermal) return profile.pageHeightMm || LEGAL_LANDSCAPE_HEIGHT_MM;

  // Add only the real printer margins. This produces one continuous receipt
  // with no fixed A4/297mm tail and no empty second page.
  // html2pdf rounds the canvas/page conversion independently; a 4mm safety
  // tail prevents a sub-pixel footer strip from becoming an empty second page.
  return Math.max(
    35,
    Math.ceil(cssPixelsToMm(Math.max(1, contentHeightPx)) + profile.marginMm * 2 + 4)
  );
}

export function getProfilePageCss(profile: ResolvedPrintProfile): string {
  if (profile.thermal) return `${profile.pageWidthMm}mm auto`;
  return `${profile.pageWidthMm}mm ${profile.pageHeightMm}mm`;
}
