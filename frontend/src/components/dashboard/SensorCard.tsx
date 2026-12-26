import { AlertTriangle, ArrowUpRight, Droplets, FlaskConical, Sprout, Sun, Thermometer, Wind } from 'lucide-react';
import { METRICS, formatValue, getSensorStatus, rangeHint } from '../../lib/sensors';
import type { MetricStat, SensorKey, SensorRangeConfig } from '../../types';

const icons = { temp: Thermometer, air_humi: Droplets, soil_humi: Sprout, light: Sun, ph: FlaskConical, co2: Wind };

export function SensorCard({
  metric,
  value,
  range,
  stats,
  faulted = false,
  onClick,
}: {
  metric: SensorKey;
  value: number | null | undefined;
  range?: SensorRangeConfig;
  stats?: MetricStat;
  faulted?: boolean;
  onClick: () => void;
}) {
  const meta = METRICS[metric];
  const status = faulted ? { state: 'fault', text: '传感器离线 · 已跳过联动' } : getSensorStatus(value, range);
  const Icon = icons[metric];

  return (
    <button
      className={`sensor-card${faulted ? ' faulted' : ''}`}
      onClick={onClick}
      aria-label={faulted ? `查看${meta.name}趋势（传感器故障或未接入）` : `查看${meta.name}趋势`}
    >
      <div className="sensor-top">
        <span className="metric-icon" style={{ color: faulted ? undefined : meta.color }}>
          <Icon size={20} />
        </span>
        {faulted ? (
          <span className="sensor-fault-badge" title="下位机健康掩码检测到该路传感器未响应或未接入">
            <AlertTriangle size={11} />
            传感器故障
          </span>
        ) : (
          <ArrowUpRight size={16} className="muted" />
        )}
      </div>
      <div className="metric-name">{meta.name}</div>
      <div className={`metric-value${faulted ? ' is-faulted' : ''}`}>
        {faulted ? '—' : formatValue(value)}
        <span>{meta.unit}</span>
      </div>
      <div className={`metric-state state-${status.state}`}>
        <i />
        {status.text}
      </div>
      <div className="metric-range">{faulted ? '请检查传感器接线或供电' : rangeHint(range)}</div>
      <div className="metric-extremes" title="过去 24 小时最低与最高读数">
        24h 范围 {formatValue(stats?.min)}–{formatValue(stats?.max)} {meta.unit}
      </div>
      <div className="metric-stat">
        <span>24h 均值</span>
        <strong>
          {formatValue(stats?.avg)} <small>{meta.unit}</small>
        </strong>
      </div>
    </button>
  );
}
