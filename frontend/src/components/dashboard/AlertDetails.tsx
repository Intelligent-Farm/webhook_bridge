import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Modal } from '../Modal';
import { AlertThresholds } from './AlertThresholds';
import { alertApi } from '../../api/alerts';
import { METRICS, formatValue } from '../../lib/sensors';
import { errorMessage } from '../../lib/errors';
import type { AlertDetail, AlertRecord, AlertTrendRange } from '../../types/alerts';
import type { SensorKey } from '../../types';

export const alertTime = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
export function AlertBadges({ alert }: { alert: AlertRecord }) {
  return <div className="alert-badges"><span className={`alert-pill ${alert.level}`}>{alert.level === 'critical' ? '严重' : '一般'}</span><span className={`alert-pill ${alert.status}`}>{alert.status === 'active' ? '告警中' : '已恢复'}</span><span className={`alert-pill ${alert.acknowledged_at ? '' : 'pending'}`}>{alert.acknowledged_at ? '已确认' : '待确认'}</span></div>;
}
export function AlertDetails({ id, revision, csrf, onChanged, onClose, onTrend }: {
  id: number; revision: number; csrf: string; onChanged: () => void; onClose: () => void;
  onTrend: (metric: SensorKey, range: AlertTrendRange) => void;
}) {
  const [detail, setDetail] = useState<AlertDetail | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    const request = new AbortController();
    alertApi.detail(id, request.signal).then(value => {
      if (!request.signal.aborted) { setDetail(value); setError(''); }
    }).catch(reason => { if (!request.signal.aborted) setError(errorMessage(reason)); });
    return () => request.abort();
  }, [id, revision, reload]);
  async function acknowledge() {
    if (!detail || busy) return;
    const request = new AbortController(); action.current = request;
    setBusy(true); setActionError('');
    try {
      await alertApi.acknowledge(detail.id, detail.version, note.trim(), csrf, request.signal);
      if (request.signal.aborted) return;
      setNote(''); setReload(value => value + 1); onChanged();
    } catch (reason) {
      if (request.signal.aborted) return;
      const conflict = axios.isAxiosError(reason) && reason.response?.status === 409;
      setActionError(conflict ? '告警已发生变化，已刷新详情，请核对后重新确认。' : errorMessage(reason));
      setReload(value => value + 1); onChanged();
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  return <Modal title="告警详情" onClose={onClose} wide><div className="alert-dialog-body">
    {error && <p className="error-box" role="alert">{error}<button className="text-button" onClick={() => setReload(value => value + 1)}>重试</button></p>}
    {!detail ? !error && <p className="empty-state">正在加载告警…</p> : <>
      <div className="alert-detail-heading"><h3>{METRICS[detail.metric].name} · {detail.direction === 'high' ? '偏高' : '偏低'}</h3><AlertBadges alert={detail} /></div>
      {detail.waiting_for_data && detail.status === 'active' && <p className="stale-notice">等待有效数据，尚未确认环境恢复。</p>}
      <dl className="alert-facts"><div><dt>开始异常</dt><dd>{alertTime(detail.started_at)}</dd></div><div><dt>触发告警</dt><dd>{alertTime(detail.triggered_at)}</dd></div><div><dt>最近有效上报</dt><dd>{alertTime(detail.last_seen_at)}</dd></div><div><dt>恢复时间</dt><dd>{alertTime(detail.recovered_at)}</dd></div><div><dt>当前读数</dt><dd>{formatValue(detail.current_value)} {detail.range.unit}</dd></div><div><dt>异常极值</dt><dd>{formatValue(detail.extreme_value)} {detail.range.unit}</dd></div></dl>
      <p className="muted">当前状态：{({ good: '适宜', warning: '一般异常', alert: '严重异常', unknown: '暂无有效数据' })[detail.current_state]}</p>
      <AlertThresholds range={detail.range} label="触发时阈值" />
      <button className="button" onClick={() => {
        const start = new Date(new Date(detail.started_at).getTime() - 5 * 60000).toISOString();
        const end = new Date((detail.recovered_at ? new Date(detail.recovered_at).getTime() : Date.now()) + 5 * 60000).toISOString();
        onTrend(detail.metric, { start, end });
      }}>查看相关趋势</button>
      <section className="alert-confirm"><h3>共同确认</h3><p className="muted">确认表示已知晓，环境恢复由后续读数判断。</p>
        {detail.acknowledged_at ? <p>{detail.acknowledged_by || '用户'} · {alertTime(detail.acknowledged_at)}{detail.note && <span className="alert-note">{detail.note}</span>}</p> : <form onSubmit={event => { event.preventDefault(); void acknowledge(); }}><label>确认备注（可选）<textarea rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} disabled={busy} /></label><button className="button primary" disabled={busy || !csrf || !!error}>{busy ? '正在确认…' : '确认告警'}</button></form>}
        {actionError && <p role="alert" className="error-box">{actionError}</p>}
      </section>
      <section><h3>告警历程</h3><ol className="alert-timeline">{detail.events.map((event, index) => <li key={`${event.at}-${index}`}><strong>{({ triggered: '触发告警', escalated: '升级为严重告警，重新待确认', recovered: '环境已恢复', acknowledged: '已确认告警' })[event.kind]}</strong><time>{alertTime(event.at)}</time>{event.actor && <span>{event.actor}</span>}{event.note && <p>{event.note}</p>}</li>)}</ol></section>
    </>}
  </div></Modal>;
}
