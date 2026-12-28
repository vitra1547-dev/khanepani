import { useCallback, useEffect, useState } from 'react';
import {
  applyManualOverride,
  resolveAutoRollover,
  type AutoRolloverState,
} from './nepalTime';

/**
 * Tracks a date input defaulting to Nepal "today" (`todayIsoDate`).
 * Automatically rolls over at Nepal midnight (`Asia/Kathmandu`) unless the user
 * has manually picked a different date (`isManual: true`).
 */
export function useAutoNepalDate(todayIsoDate: string) {
  const [state, setState] = useState<AutoRolloverState>(() => ({
    value: todayIsoDate,
    isManual: false,
  }));

  useEffect(() => {
    setState((prev) => resolveAutoRollover(prev, todayIsoDate));
  }, [todayIsoDate]);

  const setDate = useCallback(
    (next: string) => {
      setState(applyManualOverride(next, todayIsoDate));
    },
    [todayIsoDate],
  );

  const resetToToday = useCallback(() => {
    setState({ value: todayIsoDate, isManual: false });
  }, [todayIsoDate]);

  return {
    date: state.value,
    isManual: state.isManual,
    setDate,
    resetToToday,
  };
}
