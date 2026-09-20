import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useLogs } from '../src/hooks/useLogs';
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
it('records distinct entries on a LAN HTTP origin without randomUUID', () => {
  vi.stubGlobal('crypto', {});
  const { result } = renderHook(() => useLogs('http-test-user'));
  act(() => { result.current.addLog('connected'); result.current.addLog('reading'); });
  expect(result.current.logs).toHaveLength(2);
  expect(result.current.logs[0]!.id).not.toBe(result.current.logs[1]!.id);
});
