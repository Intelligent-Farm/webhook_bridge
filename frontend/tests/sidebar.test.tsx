import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useSidebar } from '../src/hooks/useSidebar';
afterEach(() => { cleanup(); localStorage.clear(); });
it('clamps dragging and restores the width after collapse and reload', () => {
  const { result, unmount } = renderHook(() => useSidebar());
  act(() => result.current.resize(999));
  expect(result.current.width).toBe(336);
  act(() => result.current.resize(260));
  act(() => result.current.toggle());
  expect(result.current.collapsed).toBe(true);
  act(() => result.current.toggle());
  expect(result.current.width).toBe(260);
  act(() => result.current.resize(-1));
  expect(result.current.width).toBe(200);
  unmount();
  const restored = renderHook(() => useSidebar());
  expect(restored.result.current.width).toBe(200);
});
