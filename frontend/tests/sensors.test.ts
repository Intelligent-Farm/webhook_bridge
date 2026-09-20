import { expect, it } from 'vitest';
import { getSensorStatus, toTrendRows, chartTick, localDateTime } from '../src/lib/sensors';
import type { SensorRangeConfig } from '../src/types';
const range: SensorRangeConfig = {
  name: '空气温度', unit: '℃', bands: [
    { max: 18, state: 'warning', text: '偏凉', inclusive: false },
    { max: 28, state: 'good', text: '适宜' },
    { max: null, state: 'alert', text: '高温' },
  ],
};
it('respects threshold inclusivity and treats missing data as unknown', () => {
  expect(getSensorStatus(18, range).state).toBe('good');
  expect(getSensorStatus(28, range).state).toBe('good');
  expect(getSensorStatus(28.1, range).state).toBe('alert');
  expect(getSensorStatus(null, range).state).toBe('unknown');
  expect(getSensorStatus(20, undefined).state).toBe('unknown');
});
it('keeps missing trend readings separate from a real zero', () => {
  const rows = toTrendRows({ labels: ['a', 'b'], full_labels: ['2026-09-19 12:00:00', '2026-09-19 12:00:05'], datasets: { temp: [0, null] } });
  expect(rows[0]?.temp).toBe(0);
  expect(rows[1]?.temp).toBeNull();
  expect(rows[0]?.co2).toBeUndefined();
});

it('keeps the identifying date on long-range chart axes', () => {
  expect(chartTick('2026-09-01 00:00:00', 'month')).toBe('2026-09');
  expect(chartTick('2026-09-19 00:00:00', 'week')).toBe('09-19');
  expect(chartTick('2026-01-01 00:00:00', 'year')).toBe('2026');
  expect(chartTick('2026-09-19 12:34:55', 'live')).toBe('12:34:55');
});
it('preserves seconds when generating export bounds', () => {
  expect(localDateTime(new Date(2026, 8, 19, 12, 34, 59))).toBe('2026-09-19T12:34:59');
});
