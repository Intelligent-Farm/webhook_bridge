import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { Dashboard } from '../src/pages/Dashboard';
import { ThemeProvider } from '../src/hooks/useTheme';
import { useSensorStream } from '../src/hooks/useSensorStream';
import { SENSOR_KEYS } from '../src/lib/sensors';
import { toast } from 'sonner';
import { AxiosError } from 'axios';
vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, username: '测试' }, logout: async () => {} }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
class Stream extends EventTarget {
  static instances: Stream[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { super(); Stream.instances.push(this); }
  close() {}
}
const original = apiClient.defaults.adapter;
const range = { name: '温度', unit: '℃', bands: [{ max: 10, state: 'warning', text: '偏低' }, { max: 30, state: 'good', text: '适宜' }, { max: null, state: 'alert', text: '过高' }] };
let alert: any;
let requests: any[];
beforeEach(() => {
  window.history.replaceState(null, '', '/dashboard');
  localStorage.clear(); Stream.instances = []; vi.stubGlobal('EventSource', Stream);
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  alert = { id: 1, metric: 'temp', direction: 'high', level: 'critical', status: 'active', started_at: '2026-09-22T01:00:00Z', triggered_at: '2026-09-22T01:01:00Z', last_seen_at: '2026-09-22T01:02:00Z', last_value: 40, extreme_value: 41, current_value: 40, current_state: 'alert', waiting_for_data: false, recovered_at: null, acknowledged_at: null, acknowledged_by: null, note: null, version: 1, range, events: [{ kind: 'triggered', at: '2026-09-22T01:01:00Z', actor: null, note: null }] };
  requests = [];
  apiClient.defaults.adapter = async config => {
    requests.push(config);
    let data: any = {};
    if (config.url === '/api/latest') data = { time: new Date().toISOString(), temp: 40, air_humi: null, soil_humi: null, light: null, ph: null, co2: null };
    if (config.url === '/api/ranges') data = { code: 0, data: { temp: range } };
    if (config.url === '/api/trend') data = { labels: [], full_labels: [], datasets: {} };
    if (config.url === '/api/alerts/summary') data = { code: 0, data: { unconfirmed: alert.acknowledged_at ? 0 : 1, active_metrics: ['temp'], csrf_token: 'token' } };
    if (config.url === '/api/alerts') data = { code: 0, data: { items: [alert], total: 21, page: config.params?.page ?? 1, page_size: 20 } };
    if (config.url === '/api/alerts/rules') data = { code: 0, data: { rules: SENSOR_KEYS.map(metric => ({ metric, enabled: true, trigger_seconds: 60, recovery_seconds: 30, version: 1, updated_at: null, updated_by: null, range })), csrf_token: 'token' } };
    if (config.url === '/api/alerts/1/ack') alert = { ...alert, acknowledged_at: new Date().toISOString(), acknowledged_by: '测试', note: JSON.parse(config.data).note };
    if (config.url?.startsWith('/api/alerts/1')) data = { code: 0, data: alert };
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
});
afterEach(() => { cleanup(); apiClient.defaults.adapter = original; vi.unstubAllGlobals(); vi.clearAllMocks(); });
const show = () => render(<ThemeProvider><Dashboard /></ThemeProvider>);
it('opens the dedicated alert view through all entry points and preserves collapsed badge', async () => {
  show();
  const bell = await screen.findByRole('button', { name: '告警通知，1 条待确认' });
  const nav = screen.getByRole('button', { name: '告警中心，1 条待确认' });
  fireEvent.click(screen.getByRole('button', { name: '折叠侧边栏' }));
  expect(nav.querySelector('.alert-count')?.textContent).toBe('1');
  fireEvent.click(bell);
  expect(await screen.findByRole('heading', { name: '告警中心', level: 1 })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: '监测概览' }));
  fireEvent.click(screen.getByRole('button', { name: '查看告警' }));
  expect(await screen.findByRole('heading', { name: '告警中心', level: 1 })).toBeTruthy();
});
it('confirms shared alerts with a note, generation and CSRF while keeping active status', async () => {
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，1 条待确认' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看空气温度告警详情' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(await within(dialog).findByLabelText('确认备注（可选）'), { target: { value: '已检查设备' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '确认告警' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '告警通知，0 条待确认' })).toBeTruthy());
  const post = requests.find(config => config.url.endsWith('/ack'));
  expect(JSON.parse(post.data)).toEqual({ version: 1, note: '已检查设备' });
  expect(post.headers.get('X-Alert-CSRF')).toBe('token');
  expect(within(dialog).getByText('告警中')).toBeTruthy();
});
it('filters and paginates alerts and opens the incident time range in expanded trends', async () => {
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，1 条待确认' }));
  fireEvent.change(await screen.findByLabelText('告警指标'), { target: { value: 'temp' } });
  fireEvent.click(screen.getByRole('checkbox', { name: '仅待确认' }));
  fireEvent.click(await screen.findByRole('button', { name: '下一页' }));
  await waitFor(() => expect(requests.some(c => c.url === '/api/alerts' && c.params.metric === 'temp' && c.params.unconfirmed === true && c.params.page === 2)).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: '查看空气温度告警详情' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看相关趋势' }));
  expect(await screen.findByLabelText('全部趋势时间范围', {}, { timeout: 10000 })).toBeTruthy();
  await waitFor(() => expect(requests.filter(c => c.url === '/api/trend').map(c => c.params)).toEqual(expect.arrayContaining([expect.objectContaining({ unit: 'custom', start: expect.any(String), end: expect.any(String) })])));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
});
it('saves all six shared rules with versions and CSRF', async () => {
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，1 条待确认' }));
  fireEvent.click(await screen.findByRole('button', { name: '告警规则' }));
  fireEvent.change(await screen.findByLabelText('空气温度触发持续秒数'), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }));
  await waitFor(() => expect(requests.some(c => c.url === '/api/alerts/rules' && c.method === 'put')).toBe(true));
  const put = requests.find(c => c.method === 'put');
  expect(JSON.parse(put.data).rules).toHaveLength(6);
  expect(JSON.parse(put.data).rules[0]).toEqual({ metric: 'temp', enabled: true, trigger_seconds: 90, recovery_seconds: 30, version: 1 });
  expect(put.headers.get('X-Alert-CSRF')).toBe('token');
});
it('isolates named alert events from sensor readings and refreshes on open', () => {
  const onAlerts = vi.fn(), onConnect = vi.fn();
  const { result } = renderHook(() => useSensorStream({ onAlerts, onConnect }));
  act(() => { Stream.instances[0].onopen?.(); Stream.instances[0].dispatchEvent(new MessageEvent('alerts', { data: '{"notifications":[]}' })); });
  expect(onAlerts).toHaveBeenCalledWith({ notifications: [] });
  expect(onConnect).toHaveBeenCalledTimes(1);
  expect(result.current.liveData).toBeNull();
});
it('exposes list recovery times, direct confirmation, reset filters and threshold evidence', async () => {
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，1 条待确认' }));
  fireEvent.change(await screen.findByLabelText('告警指标'), { target: { value: 'temp' } });
  fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
  expect((screen.getByLabelText('告警指标') as HTMLSelectElement).value).toBe('');
  expect(await screen.findByText('恢复时间')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: '确认空气温度告警' }));
  expect(await screen.findByText('触发时阈值')).toBeTruthy();
  expect(await screen.findByRole('button', { name: '确认告警' })).toBeTruthy();
});
it('keeps initial history silent and deduplicates realtime notifications by id and version', async () => {
  show(); await screen.findByRole('button', { name: '告警通知，1 条待确认' });
  expect(toast.warning).not.toHaveBeenCalled();
  const notify = (version: number) => Stream.instances[0].dispatchEvent(new MessageEvent('alerts', { data: JSON.stringify({ notifications: [{ id: 1, metric: 'temp', level: 'critical', version }] }) }));
  await act(async () => { notify(1); notify(1); notify(2); });
  expect(toast.warning).toHaveBeenCalledTimes(2);
  const notification = vi.mocked(toast.warning).mock.calls[0][1];
  expect(notification?.action).toEqual(expect.objectContaining({ label: '查看告警', onClick: expect.any(Function) }));
  await act(async () => Stream.instances[0].dispatchEvent(new MessageEvent('alerts', { data: '{"notifications":[]}' })));
  expect(toast.warning).toHaveBeenCalledTimes(2);
});
it('shows an active incident even when the latest reading is already normal', async () => {
  const previous = apiClient.defaults.adapter as any;
  apiClient.defaults.adapter = async config => {
    const response = await previous(config);
    if (config.url === '/api/latest') response.data.temp = 20;
    return response;
  };
  show(); await screen.findByRole('button', { name: '告警通知，1 条待确认' });
  expect(within(screen.getByRole('region', { name: '环境观察消息' })).getByText('告警中')).toBeTruthy();
});
it('refreshes an open confirmed incident after an escalation and asks for confirmation again', async () => {
  alert.acknowledged_at = '2026-09-22T01:01:30Z'; alert.acknowledged_by = '同事';
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，0 条待确认' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看空气温度告警详情' }));
  await within(await screen.findByRole('dialog')).findByText('已确认');
  alert = { ...alert, acknowledged_at: null, acknowledged_by: null, version: 2 };
  await act(async () => Stream.instances[0].dispatchEvent(new MessageEvent('alerts', { data: '{"notifications":[{"id":1,"metric":"temp","level":"critical","version":2}]}' })));
  expect(await screen.findByRole('button', { name: '确认告警' })).toBeTruthy();
  expect(await screen.findByRole('button', { name: '告警通知，1 条待确认' })).toBeTruthy();
});
it('rejects stale confirmations and refreshes the detail before another attempt', async () => {
  const previous = apiClient.defaults.adapter as any;
  apiClient.defaults.adapter = async config => {
    if (config.url?.endsWith('/ack')) {
      requests.push(config); alert = { ...alert, version: 2 };
      throw new AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined, { data: { message: '版本冲突' }, status: 409, statusText: 'Conflict', headers: {}, config });
    }
    return previous(config);
  };
  show(); fireEvent.click(await screen.findByRole('button', { name: '告警通知，1 条待确认' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看空气温度告警详情' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认告警' }));
  expect(await screen.findByText('告警已发生变化，已刷新详情，请核对后重新确认。')).toBeTruthy();
  await waitFor(() => expect((screen.getByRole('button', { name: '确认告警' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: '确认告警' }));
  await waitFor(() => expect(JSON.parse(requests.filter(c => c.url.endsWith('/ack')).at(-1).data).version).toBe(2));
});
