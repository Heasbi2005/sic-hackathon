import type { Locale } from './dictionary';

/**
 * Product default today is Arabic, matching the live locale fallback.
 * refactoring.md section 4 specifies English as the primary language.
 * Changing the shipped default is a product decision and is not done here.
 */
export const DEFAULT_LOCALE: Locale = 'ar';
