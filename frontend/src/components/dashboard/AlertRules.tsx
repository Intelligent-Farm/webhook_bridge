import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Modal } from '../Modal';
import { alertApi } from '../../api/alerts';
import { errorMessage } from '../../lib/errors';
import { METRICS } from '../../lib/sensors';
import { alertTime } from './AlertDetails';
import { AlertThresholds } from './AlertThresholds';
import type { AlertRule } from '../../types/alerts';
export function AlertRules({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [rules, setRules] = useState<AlertRule[] | null>(null);
  const [csrf, setCsrf] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [conflict, setConflict] = useState(false);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    const request = new AbortController();
    setRules(null); setError(''); setConflict(false);
    alertApi.rules(request.signal).then(value => {
      if (!request.signal.aborted) { setRules(value.rules); setCsrf(value.csrf_token); }
    }).catch(reason => { if (!request.signal.aborted) setError(errorMessage(reason)); });
    return () => request.abort();
  }, [reload]);
  async function save() {
    if (!rules || busy || conflict) return;
    const request = new AbortController(); action.current = request;
    setBusy(true); setError('');
    try {
      await alertApi.saveRules(rules, csrf, request.signal);
      if (!request.signal.aborted) { onChanged(); onClose(); }
    } catch (reason) {
      if (request.signal.aborted) return;
      const stale = axios.isAxiosError(reason) && reason.response?.status === 409;
      setConflict(stale);
      setError(stale ? '规则已被其他用户修改，请重新加载后再编辑。' : errorMessage(reason));
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  return <Modal title="告警规则" onClose={onClose} wide><form className="alert-dialog-body" onSubmit={event => { event.preventDefault(); void save(); }}>
    <p className="muted">规则由所有用户共用。停用后不再触发新告警，已有告警仍会继续更新和恢复。</p>
    {error && <p className="error-box" role="alert">{error}<button type="button" className="text-button" disabled={busy} onClick={() => setReload(value => value + 1)}>重新加载规则</button></p>}
    {!rules ? !error && <p className="empty-state">正在加载规则…</p> : <><div className="alert-rules-grid">{rules.map((rule, index) => {
      const name = METRICS[rule.metric].name;
      const update = (patch: Partial<AlertRule>) => setRules(previous => previous!.map((item, i) => i === index ? { ...item, ...patch } : item));
      return <fieldset className="alert-rule" key={rule.metric} disabled={busy || conflict}><legend>{name}</legend>
        <label className="alert-checkbox"><input type="checkbox" checked={rule.enabled} onChange={event => update({ enabled: event.target.checked })} aria-label={`启用${name}告警`} />启用告警</label>
        <div className="alert-rule-times"><label>触发持续（秒）<input type="number" required min={1} max={86400} step={1} value={rule.trigger_seconds || ''} aria-label={`${name}触发持续秒数`} onChange={event => update({ trigger_seconds: Number(event.target.value) })} /></label><label>恢复持续（秒）<input type="number" required min={1} max={86400} step={1} value={rule.recovery_seconds || ''} aria-label={`${name}恢复持续秒数`} onChange={event => update({ recovery_seconds: Number(event.target.value) })} /></label></div>
        <AlertThresholds range={rule.range} />
        {rule.updated_at && <p className="muted small-text">{rule.updated_by || '用户'} · {alertTime(rule.updated_at)}</p>}
      </fieldset>;
    })}</div><div className="alert-dialog-actions"><button type="button" className="button" onClick={onClose}>取消</button><button className="button primary" disabled={busy || !csrf || conflict}>{busy ? '正在保存…' : '保存规则'}</button></div></>}
  </form></Modal>;
}
