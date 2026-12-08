/**
 * Central rule configuration for the deterministic planning engine.
 *
 * Business thresholds live here (and nowhere else in the engine). Precedence is
 * explicit: Product policy > Category policy > Tenant policy > System default.
 * The resolved configuration is stored on every plan so a plan can be replayed.
 */

import type { ResolvedRuleConfig } from './types';

export const RULESET_VERSION = 'rules-2026-12-09.3';
export const ALGORITHM_VERSION = 'engine-1.4.0';
export const CALCULATION_VERSION = 'math-1.4.0';
export const NUMERIC_PRECISION = 'money:cents;qty:milli;rate:micro;sigma:milli;rounding:half_up';

export const SYSTEM_CONFIG: ResolvedRuleConfig = {
  configVersion: 'config-2026-12-09.3',
  demand: {
    observationDays: 30,
    // null = simple average. Example when enabled: [4,3,2,1] recent week first.
    weeklyWeights: null,
    treatStockoutAsSuppressed: true,
    // Standard XYZ segmentation cut-offs for the coefficient of variation.
    variabilityXMax: 0.5,
    variabilityYMax: 1,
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
  pricing: {
    // Frozen own-price elasticities (Phase 5). Filled by the Learn stage from
    // realised weekly prices; deliberately NOT computed inside the decide path,
    // so a plan is always a pure function of (snapshot, frozen coefficients,
    // config). An empty map means no product has a credible fit and markdowns
    // must be modelled as demand-neutral rather than with a guessed uplift.
    elasticityByProduct: {},
    minimumBuckets: 8,
    minimumR2: 0.3,
  },
  inventory: {
    targetCoverDays: 30,
    slowMovingCoverDays: 60,
    slowMovingVelocityThreshold: 0.5,
    deadStockDays: 90,
    highExposureCents: 50000,
    holdingCostPctPerYear: 0.2,
  },
  replenishment: {
    leadTimeDays: 7,
    safetyDays: 7,
    roundToCarton: true,
    // Statistical safety stock is the default: SS = z(alpha) * sigma_d * sqrt(L)
    safetyStockMethod: 'statistical',
    // 'cycle' keeps the historical behaviour; 'fill' protects a unit fill rate
    // instead and needs the replenishment quantity as well as sigma.
    serviceLevelMetric: 'cycle',
    cycleServiceLevel: 0.95,
    fillRateTarget: 0.95,
    // 0 = economic order quantity disabled; the coverage-based target is used.
    // Set this per tenant to switch replenishment to an EOQ / (s,S) policy.
    orderingCostCents: 0,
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
  if (!(config.replenishment.cycleServiceLevel > 0.5 && config.replenishment.cycleServiceLevel < 1)) {
    problems.push('replenishment.cycleServiceLevel must be strictly between 0.5 and 1');
  }
  if (!['cycle', 'fill'].includes(config.replenishment.serviceLevelMetric)) {
    problems.push("replenishment.serviceLevelMetric must be 'cycle' or 'fill'");
  }
  if (!(config.replenishment.fillRateTarget > 0 && config.replenishment.fillRateTarget < 1)) {
    problems.push('replenishment.fillRateTarget must be strictly between 0 and 1');
  }
  if (!(config.replenishment.orderingCostCents >= 0)) {
    problems.push('replenishment.orderingCostCents must be >= 0 (0 disables the EOQ model)');
  }
  const elasticityEntries = Object.entries(config.pricing?.elasticityByProduct || {});
  for (const [productId, value] of elasticityEntries) {
    if (!Number.isFinite(value) || value >= 0) {
      problems.push(`pricing.elasticityByProduct.${productId} must be a negative number`);
    }
  }
  positiveInt(config.pricing?.minimumBuckets ?? 0, 'pricing.minimumBuckets', 520);
  if (!((config.pricing?.minimumR2 ?? -1) >= 0 && (config.pricing?.minimumR2 ?? -1) <= 1)) {
    problems.push('pricing.minimumR2 must be between 0 and 1');
  }
  if (!(config.inventory.holdingCostPctPerYear > 0 && config.inventory.holdingCostPctPerYear <= 1)) {
    problems.push('inventory.holdingCostPctPerYear must be in (0, 1]');
  }
  if (!['statistical', 'policy'].includes(config.replenishment.safetyStockMethod)) {
    problems.push("replenishment.safetyStockMethod must be 'statistical' or 'policy'");
  }
  if (!(config.demand.variabilityXMax > 0 && config.demand.variabilityYMax > config.demand.variabilityXMax)) {
    problems.push('demand.variabilityXMax must be > 0 and demand.variabilityYMax must exceed it');
  }
  if (config.demand.weeklyWeights) {
    if (!config.demand.weeklyWeights.every(weight => Number.isFinite(weight) && weight > 0)) {
      problems.push('demand.weeklyWeights must all be positive numbers');
    }
  }
  return problems;
}
