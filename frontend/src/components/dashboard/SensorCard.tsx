import { ArrowUpRight, Droplets, FlaskConical, Sprout, Sun, Thermometer, Wind } from 'lucide-react';
import { METRICS, formatValue, getSensorStatus, rangeHint } from '../../lib/sensors';
import type { MetricStat, SensorKey, SensorRangeConfig } from '../../types';
const icons = { temp: Thermometer, air_humi: Droplets, soil_humi: Sprout, light: Sun, ph: FlaskConical, co2: Wind };
export function SensorCard({ metric, value, range, stats, selected, onClick }: { metric: SensorKey; value: number | null | undefined; range?: SensorRangeConfig; stats?: MetricStat; selected: boolean; onClick: () => void }) {
  const meta = METRICS[metric];
  const status = getSensorStatus(value, range);
  const Icon = icons[metric];
  return <button className={`sensor-card ${selected ? 'selected' : ''}`} onClick={onClick} aria-label={`查看${meta.name}趋势`} aria-pressed={selected}>
    <div className="sensor-top"><span className="metric-icon" style={{ color: meta.color }}><Icon size={20} /></span><ArrowUpRight size={16} className="muted" /></div>
    <div className="metric-name">{meta.name}</div><div className="metric-value">{formatValue(value)}<span>{meta.unit}</span></div>
    <div className={`metric-state state-${status.state}`}><i />{status.text}</div>
    <div className="metric-range">{rangeHint(range)}</div>
    <div className="metric-extremes" title="过去 24 小时最低与最高读数">24h 范围 {formatValue(stats?.min)}–{formatValue(stats?.max)} {meta.unit}</div>
    <div className="metric-stat"><span>24h 均值</span><strong>{formatValue(stats?.avg)} <small>{meta.unit}</small></strong></div>
  </button>;
}
