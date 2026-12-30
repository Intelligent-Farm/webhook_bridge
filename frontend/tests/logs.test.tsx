import { afterEach, expect, it, vi } from 'vitest';
import { createLocalId } from '../src/lib/id';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('generates distinct local IDs on a LAN HTTP origin without randomUUID', () => {
  vi.stubGlobal('crypto', {});
  const first = createLocalId();
  const second = createLocalId();
  expect(first).toBeTruthy();
  expect(second).toBeTruthy();
  expect(first).not.toBe(second);
});
