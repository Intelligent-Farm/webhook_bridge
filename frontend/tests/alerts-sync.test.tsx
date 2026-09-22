import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { useAlerts } from '../src/hooks/useAlerts';
const original = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = original; vi.useRealTimers(); });
it('ignores older summaries after a newer refresh completes', async () => {
  const resolvers: ((value: any) => void)[] = [];
  apiClient.defaults.adapter = config => new Promise(resolve => resolvers.push(data => resolve({ data: { code: 0, data }, status: 200, statusText: 'OK', headers: {}, config })));
  const { result } = renderHook(() => useAlerts());
  await waitFor(() => expect(resolvers).toHaveLength(1));
  act(() => result.current.refresh());
  await waitFor(() => expect(resolvers).toHaveLength(2));
  await act(async () => resolvers[1]({ unconfirmed: 2, active_metrics: [], csrf_token: 'new' }));
  await act(async () => resolvers[0]({ unconfirmed: 9, active_metrics: [], csrf_token: 'old' }));
  expect(result.current.summary?.unconfirmed).toBe(2);
});
it('repairs missed stream events with periodic summaries', async () => {
  vi.useFakeTimers(); let count = 1;
  apiClient.defaults.adapter = async config => ({ data: { code: 0, data: { unconfirmed: count, active_metrics: [], csrf_token: 'token' } }, status: 200, statusText: 'OK', headers: {}, config });
  const { result } = renderHook(() => useAlerts());
  await act(async () => {});
  expect(result.current.summary?.unconfirmed).toBe(1);
  count = 0;
  await act(async () => vi.advanceTimersByTime(15000));
  expect(result.current.summary?.unconfirmed).toBe(0);
});
