import { expect, it } from 'vitest';
import { chartRows } from '../src/components/dashboard/TrendChart';

it('fills missing chart readings with zero without changing source data or marking measured zero as missing', () => {
  const source = [{ time: '2026-09-21T10:00:00', temp: null, air_humi: 0 }, { time: '2026-09-21T10:01:00', temp: 24 }];
  const result = chartRows(source, ['temp', 'air_humi']);
  expect(result[0]).toMatchObject({ temp: 0, air_humi: 0, missing: ['temp'] });
  expect(result[1]).toMatchObject({ temp: 24, air_humi: 0, missing: ['air_humi'] });
  expect(source[0]?.temp).toBeNull();
  expect(source[1]).not.toHaveProperty('air_humi');
});
