import { useEffect, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, Maximize2, RefreshCw } from 'lucide-react';
import { sensorApi } from '../../api/sensor';
import { errorMessage } from '../../lib/errors';
import { chartTick, METRICS, SENSOR_KEYS, timestamp, toTrendRows } from '../../lib/sensors';
import type { TrendRow } from '../../lib/sensors';
import type { SensorData, SensorKey, TrendInterval } from '../../types';
const pairs: SensorKey[][] = [['temp', 'air_humi'], ['soil_humi', 'light'], ['ph', 'co2']];
export function AllTrends({ live, initialExpanded = null }: { live: SensorData | null; initialExpanded?: SensorKey | null }) {
  const [expanded, setExpanded] = useState<SensorKey | null>(initialExpanded);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastExpanded = useRef<SensorKey | null>(null);
  const cardButtons = useRef<Partial<Record<SensorKey, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (expanded) { lastExpanded.current = expanded; headingRef.current?.focus(); }
    else if (lastExpanded.current) cardButtons.current[lastExpanded.current]?.focus();
  }, [expanded]);
  const [unit, setUnit] = useState<TrendInterval>('live');
  const [revision, setRevision] = useState(0);
  const [series, setSeries] = useState<Partial<Record<SensorKey, TrendRow[]>>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setErrors([]); setSeries({});
    Promise.allSettled(pairs.map(fields => sensorApi.getTrend({ fields, unit }, controller.signal))).then(results => {
      if (controller.signal.aborted) return;
      const next: Partial<Record<SensorKey, TrendRow[]>> = {};
      const failures: string[] = [];
      results.forEach((result, index) => {
        if (result.status === 'rejected') { failures.push(errorMessage(result.reason)); return; }
        let rows = toTrendRows(result.value);
        const latest = liveRef.current;
        if (unit === 'live' && latest?.time && (!rows.length || timestamp(latest.time) > timestamp(rows[rows.length - 1]!.time))) {
          rows = [...rows, { ...latest, time: typeof latest.time === 'number' ? new Date(latest.time * 1000).toISOString() : latest.time }].slice(-60);
        }
        pairs[index]!.forEach(key => { next[key] = rows; });
      });
      setSeries(next); setErrors([...new Set(failures)]); setLoading(false);
    });
    return () => controller.abort();
  }, [unit, revision]);
  useEffect(() => {
    if (unit !== 'live' || !live?.time || loading) return;
    const time = typeof live.time === 'number' ? new Date(live.time * 1000).toISOString() : live.time;
    setSeries(previous => Object.fromEntries(SENSOR_KEYS.map(key => {
      const rows = previous[key] ?? [];
      return [key, rows.length && timestamp(time) <= timestamp(rows[rows.length - 1]!.time) ? rows : [...rows, { ...live, time }].slice(-60)];
    })));
  }, [unit, live, loading]);
  return <div className={`all-trends ${expanded ? 'is-expanded' : ''}`} onKeyDown={event => { if (expanded && event.key === 'Escape') { event.stopPropagation(); setExpanded(null); } }}><div className="all-trends-toolbar">{expanded ? <button className="button" onClick={() => setExpanded(null)}><ArrowLeft size={16} />返回全部趋势</button> : <p className="muted">六项环境指标 · 统一时间范围，各自独立刻度</p>}<div className="toolbar"><label><span className="sr-only">全部趋势时间范围</span><select value={unit} onChange={e => setUnit(e.target.value as TrendInterval)}>{([['live', '实时'], ['30m', '30 分钟'], ['1h', '1 小时'], ['6h', '6 小时'], ['12h', '12 小时'], ['hour', '24 小时'], ['day', '7 天'], ['week', '8 周'], ['month', '12 个月'], ['year', '5 年']] as const).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label><button className="button" disabled={loading} onClick={() => setRevision(v => v + 1)}><RefreshCw size={16} />刷新</button></div></div>
    {!!errors.length && <p className="error-box" role="alert">部分趋势加载失败：{errors.join('；')}</p>}
    <div className={`all-trends-grid ${expanded ? 'expanded-grid' : ''}`}>{(expanded ? [expanded] : SENSOR_KEYS).map(key => <section className={`surface trend-tile ${expanded ? 'expanded-tile' : 'expandable-tile'}`} key={key} onClick={() => { if (!expanded) setExpanded(key); }}><div className="trend-tile-heading"><h3 ref={expanded ? headingRef : undefined} tabIndex={expanded ? -1 : undefined}><span style={{ background: METRICS[key].color }} />{METRICS[key].name}<small>{METRICS[key].unit}</small></h3>{!expanded && <button className="icon-button" ref={element => { cardButtons.current[key] = element; }} aria-label={`放大${METRICS[key].name}趋势`} title="放大查看" onClick={() => setExpanded(key)}><Maximize2 size={17} /></button>}</div><div className="mini-chart">{loading ? <div className="empty-state">正在加载…</div> : !series[key]?.length ? <div className="empty-state">暂无可展示的数据</div> : <ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer={!!expanded} data={series[key]} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}><CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 5" /><XAxis dataKey="time" tickFormatter={value => chartTick(String(value), unit)} minTickGap={50} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} /><YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12, color: 'hsl(var(--foreground))' }} /><Line dataKey={key} name={`${METRICS[key].name} ${METRICS[key].unit}`} stroke={METRICS[key].color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>}</div></section>)}</div>
  </div>;
}
