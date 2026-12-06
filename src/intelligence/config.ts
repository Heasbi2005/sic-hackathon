/**
 * Central rule configuration for the deterministic planning engine.
 *
 * Business thresholds live here (and nowhere else in the engine). Precedence is
 * explicit: Product policy > Category policy > Tenant policy > System default.
 * The resolved configuration is stored on every plan so a plan can be replayed.
 */

import type { ResolvedRuleConfig } from './types';

export const RULESET_VERSION = 'rules-2026-12-05.1';
export const ALGORITHM_VERSION = 'engine-1.0.0';
export const CALCULATION_VERSION = 'math-1.0.0';
export const NUMERIC_PRECISION = 'money:cents;qty:milli;rate:micro;rounding:half_up';

export const SYSTEM_CONFIG: ResolvedRuleConfig = {
  configVersion: 'config-2026-12-05.1',
  demand: {
    observationDays: 30,
    // null = simple average. Example when enabled: [4,3,2,1] recent week first.
    weeklyWeights: null,
    treatStockoutAsSuppressed: true,
  },
  expiry: {
    warningDays: 30,
    criticalDays: 7,
    categoryWarningDays: {},
  },
  margin: {
    minimumGrossMarginPct: 10,
    maxDiscountPct: 25,
  },
  inventory: {
    targetCoverDays: 30,
    slowMovingCoverDays: 60,
    slowMovingVelocityThreshold: 0.5,
    deadStockDays: 90,
    highExposureCents: 50000,
  },
  replenishment: {
    leadTimeDays: 7,
    safetyDays: 7,
    roundToCarton: true,
  },
  supplierReturns: {
    // The app supports supplier returns, but supplies no return-window/policy
    // data per purchase line. Disabled until an operator configures a policy.
    enabled: false,
    flatReturnCostCents: 0,
  },
  transfers: {
    // No per-warehouse stock ledger exists in the audited schema.
    enabled: false,
    costPerUnitCents: 0,
  },
  approvals: {
    financialThresholdCents: 100000,
  },
  rounding: {
    money: 'half_up_to_cent',
    quantity: 'half_up_to_milli_unit',
  },
};

export interface ConfigPolicy {
  /** Partial overrides for any nested block (tenant-level policy). */
  tenant?: DeepPartialConfig;
  /** Category-specific policies, keyed by product category exactly as stored. */
  categories?: Record<string, DeepPartialConfig>;
  /** Product-specific policies, keyed by product id. */
  products?: Record<string, DeepPartialConfig>;
}

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown>
    ? Partial<T[K]>
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export type DeepPartialConfig = DeepPartial<ResolvedRuleConfig>;

function mergeBlock<T extends object>(base: T, override?: Partial<T>): T {
  if (!override) return { ...base };
  const next: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const current = next[key];
      next[key] = current && typeof current === 'object' && !Array.isArray(current)
        ? { ...(current as object), ...(value as object) }
        : { ...(value as object) };
    } else {
      next[key] = value;
    }
  }
  return next as T;
}

/** Merge configs in precedence order: lowest first, highest last. */
export function mergeConfigs(...layers: Array<DeepPartialConfig | undefined>): ResolvedRuleConfig {
  let result: ResolvedRuleConfig = structuredClone(SYSTEM_CONFIG);
  for (const layer of layers) {
    if (!layer) continue;
    const next = structuredClone(result) as unknown as Record<string, unknown>;
    for (const [block, value] of Object.entries(layer)) {
      if (value === undefined) continue;
      if (block === 'configVersion') {
        next.configVersion = value;
        continue;
      }
      const current = next[block];
      next[block] = current && typeof current === 'object' && !Array.isArray(current)
        ? mergeBlock(current as object, value as object)
        : value;
    }
    result = next as unknown as ResolvedRuleConfig;
  }
  // Rounding policy is fixed by the engine; a caller cannot weaken it.
  result.rounding = { ...SYSTEM_CONFIG.rounding };
  return result;
}

export function resolveConfig(policy?: ConfigPolicy): ResolvedRuleConfig {
  return mergeConfigs(
    SYSTEM_CONFIG,
    policy?.tenant,
    undefined,
  );
}

/** Resolve a product's effective config using the documented precedence. */
export function resolveProductConfig(
  policy: ConfigPolicy | undefined,
  category: string,
  productId: string,
): ResolvedRuleConfig {
  return mergeConfigs(
    SYSTEM_CONFIG,
    policy?.tenant,
    policy?.categories?.[category],
    policy?.products?.[productId],
  );
}

export function validateConfig(config: ResolvedRuleConfig): string[] {
  const problems: string[] = [];
  const positiveInt = (value: number, label: string, max: number) => {
    if (!Number.isSafeInteger(value) || value <= 0 || value > max) {
      problems.push(`${label} must be an integer between 1 and ${max}`);
    }
  };
  positiveInt(config.demand.observationDays, 'demand.observationDays', 365);
  positiveInt(config.expiry.warningDays, 'expiry.warningDays', 3650);
  positiveInt(config.expiry.criticalDays, 'expiry.criticalDays', 365);
  positiveInt(config.inventory.targetCoverDays, 'inventory.targetCoverDays', 365);
  positiveInt(config.inventory.slowMovingCoverDays, 'inventory.slowMovingCoverDays', 3650);
  positiveInt(config.replenishment.leadTimeDays, 'replenishment.leadTimeDays', 365);
  positiveInt(config.replenishment.safetyDays, 'replenishment.safetyDays', 365);
  if (config.expiry.criticalDays > config.expiry.warningDays) {
    problems.push('expiry.criticalDays must not exceed expiry.warningDays');
  }
  if (!(config.margin.minimumGrossMarginPct >= 0 && config.margin.minimumGrossMarginPct < 100)) {
    problems.push('margin.minimumGrossMarginPct must be in [0, 100)');
  }
  if (!(config.margin.maxDiscountPct >= 0 && config.margin.maxDiscountPct <= 100)) {
    problems.push('margin.maxDiscountPct must be in [0, 100]');
  }
  if (config.demand.weeklyWeights) {
    if (!config.demand.weeklyWeights.every(weight => Number.isFinite(weight) && weight > 0)) {
      problems.push('demand.weeklyWeights must all be positive numbers');
    }
  }
  return problems;
}
