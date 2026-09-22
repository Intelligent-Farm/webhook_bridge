import { apiClient } from './client';
import type { AlertDetail, AlertFilters, AlertPage, AlertRule, AlertSummary } from '../types/alerts';

function unwrap<T>(envelope: { code: number; data: T; message?: string }): T {
  if (envelope.code !== 0 || envelope.data == null) throw new Error(envelope.message || '告警数据格式错误');
  return envelope.data;
}
export const alertApi = {
  async summary(signal?: AbortSignal) { return unwrap<AlertSummary>((await apiClient.get('/api/alerts/summary', { signal })).data); },
  async list(params: AlertFilters, signal?: AbortSignal) { return unwrap<AlertPage>((await apiClient.get('/api/alerts', { params, signal })).data); },
  async detail(id: number, signal?: AbortSignal) { return unwrap<AlertDetail>((await apiClient.get(`/api/alerts/${id}`, { signal })).data); },
  async acknowledge(id: number, version: number, note: string, csrf: string, signal?: AbortSignal) {
    return unwrap<AlertDetail>((await apiClient.post(`/api/alerts/${id}/ack`, { version, note }, { signal, headers: { 'X-Alert-CSRF': csrf } })).data);
  },
  async rules(signal?: AbortSignal) { return unwrap<{ rules: AlertRule[]; csrf_token: string }>((await apiClient.get('/api/alerts/rules', { signal })).data); },
  async saveRules(rules: AlertRule[], csrf: string, signal?: AbortSignal) {
    const payload = rules.map(({ metric, enabled, trigger_seconds, recovery_seconds, version }) => ({ metric, enabled, trigger_seconds, recovery_seconds, version }));
    return unwrap((await apiClient.put('/api/alerts/rules', { rules: payload }, { signal, headers: { 'X-Alert-CSRF': csrf } })).data);
  },
};
