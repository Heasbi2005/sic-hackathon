import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnalyticsRangePreset,
  ComparisonMode,
  DashboardAnalyticsResponse,
} from '../../server/analytics/types';
import type { DailyBrief } from '../intelligence/dailyBrief';
import { apiFetch } from '../services/api';

const STORAGE_KEY = 'hesabi.ownerDashboard.filters.v1';

interface StoredFilters {
  preset: AnalyticsRangePreset;
  customFrom: string;
  customTo: string;
  comparison: ComparisonMode;
}

const DEFAULT_FILTERS: StoredFilters = {
  preset: '30d',
  customFrom: '',
  customTo: '',
  comparison: 'previous_period',
};

function loadStoredFilters(): StoredFilters {
  if (typeof window === 'undefined') return DEFAULT_FILTERS;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_FILTERS;
    const parsed = JSON.parse(raw) as Partial<StoredFilters>;
    return {
      preset: parsed.preset || '30d',
      customFrom: parsed.customFrom || '',
      customTo: parsed.customTo || '',
      comparison: parsed.comparison || 'previous_period',
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

function saveStoredFilters(filters: StoredFilters): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Ignore storage quota errors
  }
}

export interface UseOwnerDashboardOptions {
  userId?: string;
  canWrite: boolean;
  errorFallbackText: string;
  analysisDoneText: string;
  analysisErrorText: string;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function useOwnerDashboard(options: UseOwnerDashboardOptions) {
  const { userId, canWrite, errorFallbackText, analysisDoneText, analysisErrorText, showToast } = options;

  const initial = useRef<StoredFilters>(loadStoredFilters()).current;
  const [preset, setPresetState] = useState<AnalyticsRangePreset>(initial.preset);
  const [customFrom, setCustomFrom] = useState<string>(initial.customFrom);
  const [customTo, setCustomTo] = useState<string>(initial.customTo);
  const [comparison, setComparison] = useState<ComparisonMode>(initial.comparison);

  const [data, setData] = useState<DashboardAnalyticsResponse | null>(null);
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [loadingBrief, setLoadingBrief] = useState<boolean>(true);
  const [runningAnalysis, setRunningAnalysis] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<boolean>(false);

  // Monotonic sequence prevents stale responses from overwriting newer filters
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    saveStoredFilters({ preset, customFrom, customTo, comparison });
  }, [preset, customFrom, customTo, comparison]);

  const loadBrief = useCallback(async () => {
    setLoadingBrief(true);
    try {
      const res = await apiFetch('/api/intelligence/daily-brief', undefined, userId);
      if (res.ok) {
        const payload = (await res.json()) as { success?: boolean; brief?: DailyBrief };
        if (payload.brief) setBrief(payload.brief);
      }
    } catch {
      // Best-effort: fallback alerts remain visible even if daily-brief is unreachable.
    } finally {
      setLoadingBrief(false);
    }
  }, [userId]);

  const loadDashboard = useCallback(async () => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    if (hasLoadedOnceRef.current) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    setRefreshWarning(false);

    try {
      const params = new URLSearchParams({
        range: preset,
        comparison,
      });
      if (preset === 'custom' && customFrom && customTo) {
        params.set('from', customFrom);
        params.set('to', customTo);
      }

      const res = await apiFetch(
        `/api/analytics/dashboard?${params.toString()}`,
        { signal: controller.signal },
        userId
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as DashboardAnalyticsResponse;
      if (seq !== reqSeqRef.current) return;

      hasLoadedOnceRef.current = true;
      setData(payload);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== reqSeqRef.current) return;
      if (hasLoadedOnceRef.current) {
        // Keep last good data visible and show non-blocking warning
        setRefreshWarning(true);
      } else {
        setError(errorFallbackText);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [preset, customFrom, customTo, comparison, userId, errorFallbackText]);

  useEffect(() => {
    void loadDashboard();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadDashboard]);

  useEffect(() => {
    void loadBrief();
  }, [loadBrief]);

  const setPreset = useCallback(
    (next: AnalyticsRangePreset) => {
      setPresetState(next);
      if (next === 'custom' && (!customFrom || !customTo) && data) {
        setCustomFrom(data.range.from);
        setCustomTo(data.range.to);
      }
    },
    [customFrom, customTo, data]
  );

  const resetFilters = useCallback(() => {
    setPresetState('30d');
    setCustomFrom('');
    setCustomTo('');
    setComparison('previous_period');
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([loadDashboard(), loadBrief()]);
  }, [loadDashboard, loadBrief]);

  const runTodaysAnalysis = useCallback(async () => {
    if (!canWrite || runningAnalysis) return;
    setRunningAnalysis(true);
    try {
      const res = await apiFetch(
        '/api/intelligence/plans',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
        userId
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || analysisErrorText);
      }
      showToast(analysisDoneText, 'success');
      await Promise.all([loadBrief(), loadDashboard()]);
    } catch (cause: unknown) {
      showToast(cause instanceof Error ? cause.message : analysisErrorText, 'error');
    } finally {
      setRunningAnalysis(false);
    }
  }, [canWrite, runningAnalysis, userId, analysisErrorText, analysisDoneText, showToast, loadBrief, loadDashboard]);

  const hasActiveNonDefaultFilters =
    preset !== '30d' || comparison !== 'previous_period';

  return {
    preset,
    customFrom,
    customTo,
    comparison,
    setPreset,
    setCustomFrom,
    setCustomTo,
    setComparison,
    resetFilters,
    hasActiveNonDefaultFilters,
    data,
    brief,
    loading,
    isRefreshing,
    loadingBrief,
    runningAnalysis,
    error,
    refreshWarning,
    refresh,
    runTodaysAnalysis,
  };
}
