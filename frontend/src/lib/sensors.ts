import type { SensorData, SensorKey, SensorRangeConfig, TrendInterval, TrendResponse } from '../types';
export const SENSOR_KEYS: SensorKey[] = ['temp', 'air_humi', 'soil_humi', 'light', 'ph', 'co2'];
export const METRICS: Record<SensorKey, { name: string; unit: string; color: string }> = {
  temp: { name: '空气温度', unit: '℃', color: '#d67c37' },
  air_humi: { name: '空气湿度', unit: '%', color: '#4388ba' },
  soil_humi: { name: '土壤湿度', unit: '%', color: '#3b9271' },
  light: { name: '光照强度', unit: 'lux', color: '#b99a32' },
  ph: { name: '土壤 pH', unit: '', color: '#9274b2' },
  co2: { name: 'CO₂ 浓度', unit: 'ppm', color: '#609296' },
};
export function getSensorStatus(value: number | null | undefined, range?: SensorRangeConfig) {
  if (value == null || !Number.isFinite(value)) return { state: 'unknown', text: '暂无读数' } as const;
  if (!range) return { state: 'unknown', text: '阈值未加载' } as const;
  return range.bands.find(band => band.max === null || value < band.max || (band.inclusive !== false && value === band.max)) ?? { state: 'unknown', text: '状态未知' };
}
export function rangeHint(range?: SensorRangeConfig) {
  if (!range) return '等待阈值配置';
  const index = range.bands.findIndex(band => band.state === 'good');
  return index > 0 ? `适宜 ${range.bands[index - 1]!.max}–${range.bands[index]!.max} ${range.unit}` : '暂无适宜范围';
}
export function formatValue(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}
export function timestamp(time: SensorData['time']) {
  if (time == null) return NaN;
  return new Date(typeof time === 'number' ? time * 1000 : time.replace(' ', 'T')).getTime();
}
export function formatTime(time: SensorData['time']) {
  const value = timestamp(time);
  return Number.isFinite(value) ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '尚未收到数据';
}
export type TrendRow = { time: string } & Partial<Record<SensorKey, number | null>>;
export function toTrendRows(data: TrendResponse): TrendRow[] {
  return data.labels.map((label, i) => ({
    time: data.full_labels[i] ?? label,
    ...Object.fromEntries(Object.entries(data.datasets).map(([key, values]) => [key, values?.[i] ?? null])),
  }));
}

export function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
export function chartTick(value: string, unit: TrendInterval) {
  if (unit === 'year') return value.slice(0, 4);
  if (unit === 'month') return value.slice(0, 7);
  if (unit === 'week' || unit === 'day') return value.slice(5, 10);
  if (unit === 'custom') return value.slice(5, 16).replace('T', ' ');
  return value.length > 10 ? value.slice(11, unit === 'live' ? 19 : 16) : value;
}
