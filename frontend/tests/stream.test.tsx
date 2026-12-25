import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSensorStream } from '../src/hooks/useSensorStream';

class Stream extends EventTarget {
  static instances: Stream[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor() { super(); Stream.instances.push(this); }
  close() { this.closed = true; }
}
beforeEach(() => { vi.useFakeTimers(); Stream.instances = []; vi.stubGlobal('EventSource', Stream); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('keeps a healthy idle connection alive on named heartbeat events', () => {
  const { result } = renderHook(() => useSensorStream());
  const stream = Stream.instances[0]!;
  act(() => stream.onopen?.());
  act(() => { vi.advanceTimersByTime(25000); stream.dispatchEvent(new MessageEvent('heartbeat', { data: '{}' })); });
  act(() => vi.advanceTimersByTime(25000));
  expect(Stream.instances).toHaveLength(1);
  expect(stream.closed).toBe(false);
  expect(result.current.liveData).toBeNull();
});
it('reconnects a silent connection and releases all resources on unmount', () => {
  const { unmount } = renderHook(() => useSensorStream());
  act(() => Stream.instances[0]!.onopen?.());
  act(() => vi.advanceTimersByTime(39000));
  expect(Stream.instances).toHaveLength(2);
  unmount();
  expect(Stream.instances.every(stream => stream.closed)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('can enable after login and stop retrying after logout', () => {
  const { rerender } = renderHook(({ enabled }) => useSensorStream({ enabled }), { initialProps: { enabled: false } });
  expect(Stream.instances).toHaveLength(0);
  rerender({ enabled: true });
  act(() => Stream.instances[0]!.onopen?.());
  act(() => vi.advanceTimersByTime(39000));
  expect(Stream.instances).toHaveLength(2);
  act(() => Stream.instances[1]!.onerror?.());
  rerender({ enabled: false });
  act(() => vi.advanceTimersByTime(100000));
  expect(Stream.instances).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});
it('routes named device_ack events without treating them as sensor readings', () => {
  const onDeviceAck = vi.fn();
  const { result } = renderHook(() => useSensorStream({ onDeviceAck }));
  const stream = Stream.instances[0]!;
  act(() => stream.onopen?.());
  act(() => {
    stream.dispatchEvent(new MessageEvent('device_ack', {
      data: JSON.stringify({ device: 'fan', state: 1, ok: true }),
    }));
  });
  expect(onDeviceAck).toHaveBeenCalledWith({ device: 'fan', state: 1, ok: true });
  expect(result.current.liveData).toBeNull();
});
