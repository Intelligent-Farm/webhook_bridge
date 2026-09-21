import { expect, it } from 'vitest';
import { chartRows } from '../src/components/dashboard/TrendChart';

it('preserves interior gaps and real zeros without changing source readings', () => {
  const source = [
    { time: '2026-09-21T10:00:00', temp: 24, air_humi: 0 },
    { time: '2026-09-21T10:01:00', temp: null },
    { time: '2026-09-21T10:02:00', temp: 25, air_humi: 50 },
  ];
  const result = chartRows(source, ['temp', 'air_humi']);
  expect(result.map(row => row.temp)).toEqual([24, null, 25]);
  expect(result[0]).toMatchObject({ air_humi: 0, missing: [] });
  expect(result[1]).toMatchObject({ air_humi: null, missing: ['temp', 'air_humi'] });
  expect(source[1]?.temp).toBeNull();
  expect(source[1]).not.toHaveProperty('air_humi');
});

it('keeps entirely missing or invalid metrics null rather than synthesizing zeros', () => {
  const result = chartRows([
    { time: '2026-09-21T10:00:00', temp: null, air_humi: 50 },
    { time: '2026-09-21T10:01:00', temp: NaN, air_humi: null },
    { time: '2026-09-21T10:02:00', temp: Infinity, air_humi: 52 },
  ], ['temp', 'air_humi']);
  expect(result.map(row => row.temp)).toEqual([null, null, null]);
  expect(result.every(row => row.missing.includes('temp'))).toBe(true);
  expect(result.map(row => row.air_humi)).toEqual([50, null, 52]);
});

it('does not fill leading or trailing gaps when there is a valid measurement', () => {
  const result = chartRows([{ time: 'a' }, { time: 'b', temp: 0 }, { time: 'c' }], ['temp']);
  expect(result.map(row => row.temp)).toEqual([null, 0, null]);
});
