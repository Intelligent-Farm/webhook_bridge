import { useEffect, useState } from 'react';
import { Bell, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { alertApi } from '../../api/alerts';
import { errorMessage } from '../../lib/errors';
import { METRICS, SENSOR_KEYS, formatValue } from '../../lib/sensors';
import { AlertBadges, AlertDetails, alertTime } from './AlertDetails';
import { AlertRules } from './AlertRules';
import type { AlertsModel } from '../../hooks/useAlerts';
import type { AlertFilters, AlertPage, AlertTrendRange } from '../../types/alerts';
import type { SensorKey } from '../../types';

export function AlertCenter({ model, onTrend }: { model: AlertsModel; onTrend: (metric: SensorKey, range: AlertTrendRange) => void }) {
  const [filters, setFilters] = useState<AlertFilters>({ status: 'all', page: 1, page_size: 20 });
  const [dates, setDates] = useState({ start: '', end: '' });
  const [page, setPage] = useState<AlertPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const dateError = !!dates.start && !!dates.end && new Date(dates.start) > new Date(dates.end);
  function update(patch: Partial<AlertFilters>) { setFilters(previous => ({ ...previous, ...patch, page: 1 })); }
  useEffect(() => {
    const request = new AbortController();
    if (dateError) { setLoading(false); return () => request.abort(); }
    setLoading(true);
    alertApi.list(filters, request.signal).then(value => {
      if (request.signal.aborted) return;
      const last = Math.max(1, Math.ceil(value.total / filters.page_size));
      if (filters.page > last) { setFilters(previous => ({ ...previous, page: last })); return; }
      setPage(value); setError(''); setLoading(false);
    }).catch(reason => { if (!request.signal.aborted) { setError(errorMessage(reason)); setLoading(false); } });
    return () => request.abort();
  }, [filters, model.revision, dateError]);
  return <>
    <header className="page-heading"><div><div className="eyebrow">ENVIRONMENT ALERTS</div><h1>告警中心</h1><p>留意持续异常，共同跟进环境变化。</p></div><div className="toolbar page-actions"><button className="button" onClick={() => setRulesOpen(true)}><SlidersHorizontal size={16} />告警规则</button><button className="button" disabled={loading} onClick={model.refresh}><RefreshCw size={16} className={loading ? 'spin' : ''} />刷新告警</button></div></header>
    <div className="alert-summary surface"><span className="summary-icon amber"><Bell size={21} /></span><div><strong>{model.summary?.unconfirmed ?? '—'} <span>条待确认</span></strong><p>包含已恢复、尚未确认的告警</p></div></div>
    {model.error && <p role="alert" className="error-box">告警摘要更新失败：{model.error}<button className="text-button" onClick={model.refresh}>重试</button></p>}
    <section className="surface alert-list-panel" aria-label="告警记录">
      <div className="alert-filter-top"><div className="alert-tabs" role="group" aria-label="告警状态">{(['all', 'active', 'recovered'] as const).map(status => <button key={status} className={filters.status === status ? 'selected' : ''} aria-pressed={filters.status === status} onClick={() => update({ status })}>{({ all: '全部', active: '告警中', recovered: '已恢复' })[status]}</button>)}</div><label className="alert-checkbox"><input type="checkbox" checked={!!filters.unconfirmed} onChange={event => update({ unconfirmed: event.target.checked || undefined })} />仅待确认</label></div>
      <div className="alert-filters"><label>指标<select aria-label="告警指标" value={filters.metric ?? ''} onChange={event => update({ metric: event.target.value as SensorKey || undefined })}><option value="">全部指标</option>{SENSOR_KEYS.map(key => <option key={key} value={key}>{METRICS[key].name}</option>)}</select></label><label>等级<select aria-label="告警等级" value={filters.level ?? ''} onChange={event => update({ level: event.target.value as AlertFilters['level'] || undefined })}><option value="">全部等级</option><option value="warning">一般</option><option value="critical">严重</option></select></label>{(['start', 'end'] as const).map(key => <label key={key}>{key === 'start' ? '开始时间' : '结束时间'}<input type="datetime-local" value={dates[key]} aria-label={key === 'start' ? '告警开始时间' : '告警结束时间'} onChange={event => { const value = event.target.value; setDates(previous => ({ ...previous, [key]: value })); update({ [key]: value ? new Date(value).toISOString() : undefined }); }} /></label>)}</div>
      <div className="alert-filter-reset"><button className="text-button" onClick={() => { setDates({ start: '', end: '' }); setFilters({ status: 'all', page: 1, page_size: 20 }); }}>重置筛选</button></div>
      {dateError && <p role="alert" className="error-box">结束时间不能早于开始时间。</p>}
      {error && <p role="alert" className="error-box">{error}<button className="text-button" onClick={model.refresh}>重试</button></p>}
      <div aria-busy={loading}>{!page && loading ? <p className="empty-state">正在加载告警…</p> : page && !error && !dateError && <>
        {!page.items.length ? <div className="empty-state"><Bell size={26} /><p>没有符合条件的告警</p></div> : <div className="alert-records">{page.items.map(item => <article className="alert-record" key={item.id}>
          <div className="alert-record-main"><strong>{METRICS[item.metric].name} · {item.direction === 'high' ? '偏高' : '偏低'}</strong><AlertBadges alert={item} />
            <p className="muted">开始异常 · {alertTime(item.started_at)}</p>
            {item.acknowledged_at && <p className="muted">{item.acknowledged_by || '用户'}确认 · {alertTime(item.acknowledged_at)}</p>}
          </div>
          <dl className="alert-record-values"><div><dt>最近异常值</dt><dd>{formatValue(item.last_value)} <small>{item.range.unit}</small></dd></div><div><dt>异常极值</dt><dd>{formatValue(item.extreme_value)} <small>{item.range.unit}</small></dd></div><div className="alert-recovery-time"><dt>恢复时间</dt><dd>{alertTime(item.recovered_at)}</dd></div></dl>
          <div className="alert-record-action">{item.waiting_for_data && item.status === 'active' && <span className="warning-text">等待有效数据</span>}
            <button className="button" aria-label={`查看${METRICS[item.metric].name}告警详情`} onClick={() => setSelected(item.id)}>查看详情</button>
            {!item.acknowledged_at && <button className="button primary" aria-label={`确认${METRICS[item.metric].name}告警`} onClick={() => setSelected(item.id)}>确认</button>}
          </div>
        </article>)}</div>}
        <div className="alert-pagination"><span className="muted" aria-live="polite">共 {page.total} 条 · 第 {page.page} / {Math.max(1, Math.ceil(page.total / page.page_size))} 页</span><div className="toolbar"><button className="button" disabled={loading || filters.page <= 1} onClick={() => setFilters(previous => ({ ...previous, page: previous.page - 1 }))}>上一页</button><button className="button" disabled={loading || filters.page * filters.page_size >= page.total} onClick={() => setFilters(previous => ({ ...previous, page: previous.page + 1 }))}>下一页</button></div></div>
      </>}</div>
    </section>
    {selected !== null && <AlertDetails id={selected} revision={model.revision} csrf={model.summary?.csrf_token ?? ''} onChanged={model.refresh} onClose={() => setSelected(null)} onTrend={onTrend} />}
    {rulesOpen && <AlertRules onClose={() => setRulesOpen(false)} onChanged={model.refresh} />}
  </>;
}
