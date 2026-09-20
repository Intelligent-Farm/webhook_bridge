import { useEffect, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, RefreshCw } from 'lucide-react';
import { sensorApi } from '../../api/sensor';
import { errorMessage, isCancelled } from '../../lib/errors';
import { chartTick, localDateTime, METRICS, SENSOR_KEYS, timestamp, toTrendRows } from '../../lib/sensors';
import type { TrendRow } from '../../lib/sensors';
import type { SensorData, SensorKey, TrendInterval } from '../../types';

const intervals: [TrendInterval, string][] = [['live', '实时'], ['30m', '30 分钟'], ['1h', '1 小时'], ['6h', '6 小时'], ['12h', '12 小时'], ['hour', '24 小时'], ['day', '7 天'], ['week', '8 周'], ['month', '12 个月'], ['year', '5 年'], ['custom', '自定义']];
function localDate(date: Date) { return localDateTime(date).slice(0, 16); }
export function TrendPanel({ fields, onFields, live }: { fields: SensorKey[]; onFields: (fields: SensorKey[]) => void; live: SensorData | null }) {
  const [unit, setUnit] = useState<TrendInterval>('live');
  const [start, setStart] = useState(() => localDate(new Date(Date.now() - 86400000)));
  const [end, setEnd] = useState(() => localDate(new Date()));
  const [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const [rows, setRows] = useState<TrendRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const liveRef = useRef(live);
  liveRef.current = live;
  const fieldKey = fields.join(',');
  const invalidRange = !start || !end || new Date(start).getTime() >= new Date(end).getTime();
  const pendingCustom = unit === 'custom' && (!range || range.start !== start || range.end !== end);
  useEffect(() => {
    if (unit === 'custom' && !range) { setRows([]); setLoading(false); setError(''); return; }
    const controller = new AbortController();
    setLoading(true); setError(''); setRows([]);
    sensorApi.getTrend({ unit, fields: fieldKey.split(',') as SensorKey[], ...(unit === 'custom' && range ? range : {}) }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        let next = toTrendRows(data);
        const current = liveRef.current;
        if (unit === 'live' && current?.time && (!next.length || timestamp(current.time) > timestamp(next[next.length - 1]!.time))) {
          next = [...next, { ...current, time: typeof current.time === 'number' ? new Date(current.time * 1000).toISOString() : current.time }].slice(-60);
        }
        setRows(next);
      }).catch(e => { if (!isCancelled(e)) setError(errorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [unit, fieldKey, range, revision]);
  useEffect(() => {
    if (unit !== 'live' || !live?.time || loading) return;
    const time = typeof live.time === 'number' ? new Date(live.time * 1000).toISOString() : live.time;
    setRows(previous => {
      if (previous.length && timestamp(time) <= timestamp(previous[previous.length - 1]!.time)) return previous;
      return [...previous, { ...live, time }].slice(-60);
    });
  }, [live, unit, loading]);
  function exportFilters() {
    if (unit === 'custom') return range ?? {};
    const date = new Date();
    const minutes: Partial<Record<TrendInterval, number>> = { '30m': 30, '1h': 60, '6h': 360, '12h': 720, hour: 1440, day: 10080, week: 80640 };
    const from = new Date(date);
    if (minutes[unit]) from.setMinutes(from.getMinutes() - minutes[unit]!);
    else if (unit === 'month') from.setMonth(from.getMonth() - 12);
    else if (unit === 'year') from.setFullYear(from.getFullYear() - 5);
    else if (unit === 'live' && rows[0]) return { start: rows[0].time, end: rows[rows.length - 1]!.time };
    else return {};
    return { start: localDateTime(from), end: localDateTime(date) };
  }
  return <section className="surface trend-panel" id="trend" aria-labelledby="trend-heading">
    <header className="section-heading"><div><h2 id="trend-heading">环境趋势</h2><p>观察变化，理解环境的节律</p></div><div className="toolbar"><button className="icon-button" title="刷新趋势" aria-label="刷新趋势" onClick={() => setRevision(v => v + 1)} disabled={loading}><RefreshCw size={17} /></button><a className={`button small ${pendingCustom || loading || !rows.length ? 'disabled-link' : ''}`} aria-disabled={pendingCustom || loading || !rows.length} href={sensorApi.getExportUrl({ fields, ...exportFilters() })} onClick={e => { if (pendingCustom || loading || !rows.length) e.preventDefault(); }}><Download size={15} />导出所选数据</a></div></header>
    <div className="trend-controls"><div className="metric-tabs" aria-label="趋势指标">{SENSOR_KEYS.map(key => <button key={key} aria-pressed={fields.includes(key)} className={fields.includes(key) ? 'is-active' : ''} onClick={() => onFields(fields.includes(key) ? fields.length > 1 ? fields.filter(field => field !== key) : fields : fields.length < 2 ? [...fields, key] : [fields[0]!, key])}>{METRICS[key].name}</button>)}</div><label className="interval-label"><span className="sr-only">趋势时间范围</span><select value={unit} onChange={e => setUnit(e.target.value as TrendInterval)}>{intervals.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
    {unit === 'custom' && <form className="custom-range" onSubmit={e => { e.preventDefault(); if (!invalidRange) setRange({ start, end }); }}><label>开始时间<input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} required /></label><label>结束时间<input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} required /></label><button className="button primary" disabled={invalidRange}>查询</button>{invalidRange && <span className="error-text">结束时间须晚于开始时间</span>}</form>}
    <div className="chart-area" aria-label="传感器趋势折线图">
      {error ? <div className="empty-state" role="alert"><strong>趋势暂时无法加载</strong><p>{error}</p><button className="button" onClick={() => setRevision(v => v + 1)}>重新加载</button></div> : loading ? <div className="empty-state" role="status">正在读取历史数据…</div> : !rows.length ? <div className="empty-state"><strong>{unit === 'custom' && !range ? '选择时间后点击查询' : '这个时段暂无数据'}</strong><p>数据上报后，环境变化会呈现在这里。</p></div> : <ResponsiveContainer width="100%" height="100%"><LineChart data={rows} margin={{ top: 12, right: 8, left: -16, bottom: 0 }}><CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="time" tickFormatter={time => chartTick(String(time), unit)} minTickGap={48} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} /><YAxis yAxisId="left" domain={['auto', 'auto']} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />{fields.length > 1 && <YAxis yAxisId="right" orientation="right" domain={['auto', 'auto']} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />}<Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 10, fontSize: 12, color: 'hsl(var(--foreground))' }} />{fields.map((key, index) => <Line key={key} yAxisId={index === 0 ? 'left' : 'right'} dataKey={key} name={`${METRICS[key].name} ${METRICS[key].unit}`} type="monotone" stroke={METRICS[key].color} strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />)}</LineChart></ResponsiveContainer>}
    </div><footer className="chart-footer"><span>{unit === 'live' ? '最近 60 条 · 实时追加' : '历史聚合数据 · 点击刷新更新'} · 最多对比两项指标</span><span>CSV 最多导出 10,000 条</span></footer>
  </section>;
}
