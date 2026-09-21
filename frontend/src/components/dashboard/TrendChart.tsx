import { useId, useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTick, formatTime, formatValue, METRICS } from '../../lib/sensors';
import type { TrendRow } from '../../lib/sensors';
import type { SensorKey, TrendInterval } from '../../types';

// Missing readings remain gaps; never synthesize zero measurements.
export function chartRows(rows: TrendRow[], fields: SensorKey[]) {
  return rows.map(row => ({
    ...row,
    missing: fields.filter(key => row[key] == null || !Number.isFinite(row[key])),
    ...Object.fromEntries(fields.map(key => [key, row[key] == null || !Number.isFinite(row[key]) ? null : row[key]])),
  }));
}

function emptyRange(unit: TrendInterval): TrendRow[] {
  const end = new Date();
  const start = new Date(end);
  const minutes: Partial<Record<TrendInterval, number>> = { live: 5, '30m': 30, '1h': 60, '6h': 360, '12h': 720, hour: 1440, day: 10080, week: 80640 };
  if (unit === 'month') start.setMonth(start.getMonth() - 12);
  else if (unit === 'year') start.setFullYear(start.getFullYear() - 5);
  else start.setMinutes(start.getMinutes() - (minutes[unit] ?? 1440));
  return [{ time: start.toISOString() }, { time: end.toISOString() }];
}

export function TrendChart({ rows, fields, unit, expanded = false }: { rows: TrendRow[]; fields: SensorKey[]; unit: TrendInterval; expanded?: boolean }) {
  const id = useId().replace(/:/g, '');
  const fallback = useMemo(() => emptyRange(unit), [unit]);
  const data = useMemo(() => chartRows(rows.length ? rows : fallback, fields), [rows, fallback, fields]);
  return <div className="trend-plot">
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart accessibilityLayer={expanded} data={data} margin={{ top: 20, right: 14, left: -14, bottom: 4 }}>
        <defs>{fields.map(key => <linearGradient key={key} id={`${id}-${key}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={METRICS[key].color} stopOpacity={0.3} />
          <stop offset="95%" stopColor={METRICS[key].color} stopOpacity={0.015} />
        </linearGradient>)}</defs>
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeOpacity={0.65} strokeDasharray="3 6" />
        <XAxis dataKey="time" tickFormatter={value => chartTick(String(value), unit)} minTickGap={48} tickMargin={10} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} />
        {fields.map((key, index) => <YAxis key={key} yAxisId={key} orientation={index ? 'right' : 'left'} domain={[0, 'auto']} padding={{ top: 12, bottom: 3 }} tickCount={5} tickFormatter={value => Number(value).toLocaleString('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />)}
        <Tooltip filterNull={false} cursor={{ stroke: 'hsl(var(--muted-foreground) / .4)', strokeDasharray: '4 4' }} content={({ active, payload, label }) => active && payload?.length ? <div className="trend-tooltip">
          <time>{formatTime(String(label))}</time>
          {fields.map(key => {
            const row = payload[0]?.payload as (typeof data)[number] | undefined;
            const missing = row?.missing.includes(key);
            return <div key={key}><span className="trend-legend-dot" style={{ background: METRICS[key].color }} /><span>{METRICS[key].name}</span><strong>{formatValue(missing ? null : row?.[key])} <small>{METRICS[key].unit}</small></strong>{missing && <small className="trend-missing">暂无数据</small>}</div>;
          })}
        </div> : null} />
        {fields.map(key => <Area key={key} yAxisId={key} dataKey={key} type="monotone" connectNulls={false} stroke={METRICS[key].color} strokeWidth={2.5} fill={`url(#${id}-${key})`} fillOpacity={1} dot={data.length === 1 ? { r: 3, fill: METRICS[key].color } : false} activeDot={{ r: 5, stroke: 'hsl(var(--card))', strokeWidth: 3 }} isAnimationActive={false} />)}
      </AreaChart>
    </ResponsiveContainer>
    {data.every(row => fields.every(key => row.missing.includes(key))) && <span className="trend-empty-note">暂无数据</span>}
  </div>;
}
