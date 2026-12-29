import { useEffect, useRef, useState } from 'react';
import { TrendChart } from './TrendChart';
import { ArrowLeft, Maximize2, RefreshCw } from 'lucide-react';
import { sensorApi } from '../../api/sensor';
import { errorMessage } from '../../lib/errors';
import { METRICS, SENSOR_KEYS, timestamp, toTrendRows } from '../../lib/sensors';
import type { TrendRow } from '../../lib/sensors';
import type { AlertTrendRange } from '../../types/alerts';
import type { SensorData, SensorKey, TrendInterval } from '../../types';
const pairs: SensorKey[][] = [['temp', 'air_humi'], ['soil_humi', 'light'], ['ph', 'co2']];
export function AllTrends({ live, initialExpanded = null, initialRange = null }: { initialRange?: AlertTrendRange | null; live: SensorData | null; initialExpanded?: SensorKey | null }) {
  const [expanded, setExpanded] = useState<SensorKey | null>(initialExpanded);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastExpanded = useRef<SensorKey | null>(null);
  const cardButtons = useRef<Partial<Record<SensorKey, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (expanded) { lastExpanded.current = expanded; headingRef.current?.focus(); }
    else if (lastExpanded.current) cardButtons.current[lastExpanded.current]?.focus();
  }, [expanded]);
  const [unit, setUnit] = useState<TrendInterval>(initialRange ? 'custom' : 'live');
  const [revision, setRevision] = useState(0);
  const [series, setSeries] = useState<Partial<Record<SensorKey, TrendRow[]>>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    setExpanded(initialExpanded);
  }, [initialExpanded]);
  useEffect(() => {
    if (initialRange) {
      setUnit('custom');
    } else {
      setUnit(current => (current === 'custom' ? 'live' : current));
    }
  }, [initialRange]);
  useEffect(() => {
    const effectiveUnit: TrendInterval = unit === 'custom' && !initialRange ? 'live' : unit;
    const controller = new AbortController();
    setLoading(true); setErrors([]); setSeries({});
    Promise.allSettled(pairs.map(fields => sensorApi.getTrend({ fields, unit: effectiveUnit, ...(effectiveUnit === 'custom' && initialRange ? initialRange : {}) }, controller.signal))).then(results => {
      if (controller.signal.aborted) return;
      const next: Partial<Record<SensorKey, TrendRow[]>> = {};
      const failures: string[] = [];
      results.forEach((result, index) => {
        if (result.status === 'rejected') { failures.push(errorMessage(result.reason)); return; }
        let rows = toTrendRows(result.value);
        const latest = liveRef.current;
        if (effectiveUnit === 'live' && latest?.time && !latest.is_backfill && (!rows.length || timestamp(latest.time) > timestamp(rows[rows.length - 1]!.time))) {
          rows = [...rows, { ...latest, time: typeof latest.time === 'number' ? new Date(latest.time * 1000).toISOString() : latest.time }].slice(-60);
        }
        pairs[index]!.forEach(key => { next[key] = rows; });
      });
      setSeries(next); setErrors([...new Set(failures)]); setLoading(false);
    });
    return () => controller.abort();
  }, [unit, revision, initialRange]);
  useEffect(() => {
    if (unit !== 'live' || !live?.time || live.is_backfill || loading) return;
    const time = typeof live.time === 'number' ? new Date(live.time * 1000).toISOString() : live.time;
    setSeries(previous => Object.fromEntries(SENSOR_KEYS.map(key => {
      const rows = previous[key] ?? [];
      return [key, rows.length && timestamp(time) <= timestamp(rows[rows.length - 1]!.time) ? rows : [...rows, { ...live, time }].slice(-60)];
    })));
  }, [unit, live, loading]);
  return <div className={`all-trends ${expanded ? 'is-expanded' : ''}`} onKeyDown={event => { if (expanded && event.key === 'Escape') { event.stopPropagation(); setExpanded(null); } }}><div className="all-trends-toolbar">{expanded ? <button className="button" onClick={() => setExpanded(null)}><ArrowLeft size={16} />返回</button> : null}<div className="toolbar"><label><span className="sr-only">全部趋势时间范围</span><select value={unit} onChange={e => setUnit(e.target.value as TrendInterval)}>{initialRange && <option value="custom">告警时段</option>}{([['live', '实时'], ['30m', '30 分钟'], ['1h', '1 小时'], ['6h', '6 小时'], ['12h', '12 小时'], ['hour', '24 小时'], ['day', '7 天'], ['week', '8 周'], ['month', '12 个月'], ['year', '5 年']] as const).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label><button className="button" disabled={loading} onClick={() => setRevision(v => v + 1)}><RefreshCw size={16} />刷新</button></div></div>
    {unit === 'custom' && initialRange && <p className="muted alert-trend-range">{new Date(initialRange.start).toLocaleString('zh-CN', { hour12: false })} — {new Date(initialRange.end).toLocaleString('zh-CN', { hour12: false })}</p>}
    {!!errors.length && <p className="error-box" role="alert">部分趋势加载失败：{errors.join('；')}</p>}
    <div className={`all-trends-grid ${expanded ? 'expanded-grid' : ''}`}>{(expanded ? [expanded] : SENSOR_KEYS).map(key => <section className={`surface trend-tile ${expanded ? 'expanded-tile' : 'expandable-tile'}`} key={key} onClick={() => { if (!expanded) setExpanded(key); }}><div className="trend-tile-heading"><h3 ref={expanded ? headingRef : undefined} tabIndex={expanded ? -1 : undefined}><span style={{ background: METRICS[key].color }} />{METRICS[key].name}<small>{METRICS[key].unit}</small></h3>{!expanded && <button className="icon-button" ref={element => { cardButtons.current[key] = element; }} aria-label={`放大${METRICS[key].name}趋势`} title="放大查看" onClick={() => setExpanded(key)}><Maximize2 size={17} /></button>}</div><div className="mini-chart">{loading ? <div className="empty-state">正在加载…</div> : !series[key] ? <div className="empty-state">该指标加载失败，请刷新重试</div> : <TrendChart rows={series[key]} fields={[key]} unit={unit} expanded={!!expanded} />}</div></section>)}</div>
  </div>;
}
