/**
 * Public entry point for the deterministic Inventory Intelligence engine.
 * No I/O happens in this module tree; callers own persistence and authorization.
 */

export * from './types';
export * from './decimal';
export * from './config';
export * from './snapshot';
export * from './metrics';
export * from './priority';
export * from './rules';
export * from './actions';
export * from './plan';
export * from './lifecycle';
export * from './supersede';
export * from './decisionBrief';
export * from './metricDictionary';
export * from './recommendationCopy';
export * from './warningGuide';
export * from './warningFix';
export * from './auditBundle';
export * from './bulkFix';
export * from './scenario';
export * from './backtest';
export * from './robust';
export * from './eoq';
export * from './hashing';
export * from './pricing';
export * from './service';
export * from './dailyBrief';
export * from './businessPlan';
