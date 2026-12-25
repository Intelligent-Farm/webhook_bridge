import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ArrowRight, CircleCheck, Clock3, Download, RefreshCw, TriangleAlert, Wifi, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { useAlerts } from '../hooks/useAlerts';
import type { AlertTrendRange } from '../types/alerts';
import { useDashboardData } from '../hooks/useDashboardData';
import { useLogs } from '../hooks/useLogs';
import { Sidebar } from '../components/dashboard/Sidebar';
import type { DashboardView, Panel } from '../components/dashboard/Sidebar';
import { SensorCard } from '../components/dashboard/SensorCard';
import { AssistantCapsule } from '../components/dashboard/AssistantCapsule';
import { ThemeToggle } from '../components/ThemeToggle';
import { Modal } from '../components/Modal';
import { SENSOR_KEYS, METRICS, formatTime, formatValue, getSensorStatus, timestamp } from '../lib/sensors';
import { errorMessage } from '../lib/errors';
import { sensorApi } from '../api/sensor';
import { deviceApi } from '../api/devices';
import type { DeviceAckEvent, DeviceName } from '../api/devices';
import type { ChatMessage, SensorKey } from '../types';
const DeviceControlPanel = lazy(() => import('../components/dashboard/DeviceControlPanel').then(module => ({ default: module.DeviceControlPanel })));
const AlertCenter = lazy(() => import('../components/dashboard/AlertCenter').then(module => ({ default: module.AlertCenter })));
const AllTrends = lazy(() => import('../components/dashboard/AllTrends').then(module => ({ default: module.AllTrends })));
const ChatPanel = lazy(() => import('../components/dashboard/ChatPanel').then(module => ({ default: module.ChatPanel })));
const SettingsPanel = lazy(() => import('../components/dashboard/SettingsPanel').then(module => ({ default: module.SettingsPanel })));
const LogsPanel = lazy(() => import('../components/dashboard/LogsPanel').then(module => ({ default: module.LogsPanel })));
const DEVICE_LABELS: Record<DeviceName, string> = {
  fan: '通风风机',
  pump: '灌溉水泵',
  light: '补光灯',
  valve: '电磁阀',
  relay: '扩展继电器',
};
export function Dashboard() {
  const { user, logout } = useAuth();
  const { logs, addLog, clearLogs } = useLogs(String(user?.id ?? user?.username));
  const [view, setView] = useState<DashboardView>('overview');
  const [deviceAcks, setDeviceAcks] = useState<Partial<Record<DeviceName, DeviceAckEvent>>>({});
  const [latestAck, setLatestAck] = useState<DeviceAckEvent | null>(null);
  const alertModel = useAlerts(() => setView('alerts'));
  const refreshDeviceStatus = useCallback(() => {
    void deviceApi.getStatus().then(snapshot => {
      setDeviceAcks(previous => ({ ...previous, ...snapshot }));
    }).catch(() => {});
  }, []);
  const handleDeviceAck = useCallback((ack: DeviceAckEvent) => {
    setDeviceAcks(previous => ({ ...previous, [ack.device]: ack }));
    setLatestAck(ack);
    const label = DEVICE_LABELS[ack.device];
    if (ack.ok) {
      const msg = `${label}硬件已确认${ack.state ? '开启' : '关闭'}`;
      addLog(msg, 'info');
      toast.success(msg);
    } else {
      const msg = `${label}硬件执行失败`;
      addLog(msg, 'error');
      toast.error(msg);
    }
  }, [addLog]);
  const handleStreamConnect = useCallback(() => {
    alertModel.refresh();
    refreshDeviceStatus();
  }, [alertModel.refresh, refreshDeviceStatus]);
  const data = useDashboardData(
    reading => addLog(`收到传感器数据：温度 ${formatValue(reading.temp)} ℃ · 空气湿度 ${formatValue(reading.air_humi)}% · 土壤湿度 ${formatValue(reading.soil_humi)}%`, 'stream'),
    alertModel.onAlerts,
    handleStreamConnect,
    handleDeviceAck,
  );
  useEffect(() => { refreshDeviceStatus(); }, [refreshDeviceStatus]);
  const [trendFocus, setTrendFocus] = useState<SensorKey | null>(null);
  const [trendRange, setTrendRange] = useState<AlertTrendRange | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(Date.now());
  const previousStatus = useRef('');
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (previousStatus.current === data.status) return;
    previousStatus.current = data.status;
    addLog(data.status === 'connected' ? '实时数据连接已建立' : data.status === 'connecting' ? '正在连接实时数据' : '实时连接断开，正在自动重试', data.status === 'disconnected' ? 'warn' : 'info');
  }, [data.status, addLog]);
  const stale = !!data.latest && (!Number.isFinite(timestamp(data.latest.time)) || now - timestamp(data.latest.time) > 35000);
  const alerts = SENSOR_KEYS.filter(key => ['warning', 'alert'].includes(getSensorStatus(data.latest?.[key], data.ranges[key]).state));
  const observations = SENSOR_KEYS.filter(key => alerts.includes(key) || alertModel.summary?.active_metrics.includes(key));
  const known = SENSOR_KEYS.filter(key => getSensorStatus(data.latest?.[key], data.ranges[key]).state !== 'unknown').length;
  async function signOut() {
    setLeaving(true);
    try { await logout(); } catch (e) { toast.error(errorMessage(e)); setLeaving(false); }
  }
  const titles = { ai: 'AI 农事助手', logs: '运行日志', settings: '账户设置' };
  return <div className="app-shell"><a href="#overview" className="skip-link">跳转到监测内容</a><Sidebar username={user?.username ?? ''} view={view} alertCount={alertModel.summary?.unconfirmed ?? null} onView={next => { setTrendFocus(null); setTrendRange(null); setView(next); document.getElementById('overview')?.scrollIntoView?.({ block: 'start' }); }} onPanel={setPanel} onLogout={() => void signOut()} busy={leaving} />
    <div className="main-shell"><header className="topbar"><div className="breadcrumb">工作空间 <span>/</span> <strong>{view === 'trends' ? '全部趋势' : view === 'alerts' ? '告警中心' : '监测概览'}</strong></div><div className="toolbar"><span className={`connection ${data.status}`} title="服务器连接状态，传感器是否持续上报请查看最近读数时间">{data.status === 'connected' ? <Wifi size={15} /> : <WifiOff size={15} />}{data.status === 'connected' ? '实时连接' : data.status === 'connecting' ? '正在连接' : '等待重连'}</span><button className="icon-button alert-bell" title="告警通知" aria-label={`告警通知，${alertModel.summary?.unconfirmed ?? '未知'} 条待确认`} onClick={() => setView('alerts')}><Bell size={19} />{!!alertModel.summary?.unconfirmed && <span className="alert-count">{alertModel.summary.unconfirmed > 99 ? '99+' : alertModel.summary.unconfirmed}</span>}</button><ThemeToggle /></div></header>
    <main key={view} id="overview" className="dashboard-main">{view === 'alerts' ? <Suspense fallback={<div className="surface empty-state">正在加载告警中心…</div>}><AlertCenter model={alertModel} onTrend={(metric, range) => { setTrendFocus(metric); setTrendRange(range); setView('trends'); }} /></Suspense> : view === 'trends' ? <><header className="page-heading"><div><div className="eyebrow">ENVIRONMENT TRENDS</div><h1>全部环境趋势</h1><p>点击任意图表卡片，放大查看环境变化。</p></div></header><Suspense fallback={<div className="surface empty-state">正在加载趋势图…</div>}><AllTrends live={data.liveData} initialExpanded={trendFocus} initialRange={trendRange} /></Suspense></> : <><header className="page-heading"><div><div className="eyebrow">GROW WITH INSIGHT</div><h1>把每一刻生长，尽收眼底<span>。</span></h1><p>温室环境概览 <span className="separator">/</span> {new Date(now).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}</p></div><div className="toolbar page-actions"><a className="button" href={sensorApi.getExportUrl({ fields: SENSOR_KEYS })}><Download size={16} />导出全部指标</a><button className="button primary" disabled={data.loading} onClick={() => void data.refresh()}><RefreshCw size={16} className={data.loading ? 'spin' : ''} />刷新数据</button></div></header>
    {!!data.errors.length && <div className="error-box" role="alert">{data.errors.join('；')}<button className="text-button" onClick={() => void data.refresh()}>重试</button></div>}
    <section className="overview-strip" aria-label="监测状态摘要"><div className="overview-item"><span className="summary-icon"><CircleCheck size={21} /></span><div><small>环境状态</small><strong>{!known ? '等待有效读数' : stale ? '读数已过期' : alerts.length ? `${alerts.length} 项需要关注` : known < 6 ? '部分指标缺失' : '各项指标适宜'}</strong></div></div><div className="overview-item"><span className="summary-icon amber"><TriangleAlert size={21} /></span><div><small>关注指标 / 已知指标</small><strong>{alerts.length}<span> / {known}</span></strong></div></div><div className="overview-item last-reading"><span className="summary-icon"><Clock3 size={21} /></span><div><small>最近一次上报</small><strong className={stale ? 'warning-text' : ''}>{formatTime(data.latest?.time)}</strong></div></div></section>
    {stale && <p className="stale-notice">超过 35 秒未收到新读数。以下保留最近数据，请确认设备上报状态。</p>}
    {!data.latest && !data.loading && !data.errors.length && <p className="stale-notice">尚未收到传感器数据。设备上报后，读数会自动显示。</p>}
    <section aria-labelledby="sensors-heading"><div className="section-heading sensor-heading"><div><h2 id="sensors-heading">实时环境<span className="count-badge">6 项指标</span></h2></div><span className="muted small-text">点击卡片，查看对应趋势 <ArrowRight size={14} /></span></div><div className="sensor-grid">{SENSOR_KEYS.map(key => <SensorCard key={key} metric={key} value={data.latest?.[key]} range={data.ranges[key]} stats={data.stats[key]} onClick={() => { setTrendFocus(key); setTrendRange(null); setView('trends'); document.getElementById('overview')?.scrollIntoView?.({ block: 'start' }); }} />)}</div></section>
    <div className="analysis-grid"><Suspense fallback={<div className="surface empty-state">正在加载设备控制…</div>}><DeviceControlPanel acks={deviceAcks} latestAck={latestAck} onCommand={(message, failed) => addLog(message, failed ? 'error' : 'info')} /></Suspense><aside className="insights-column"><section className="surface attention-panel"><div className="section-heading"><h2>环境观察</h2><button className="text-button" onClick={() => setView('alerts')}>查看告警</button></div><div className="attention-panel-scroll" role="region" aria-label="环境观察消息" tabIndex={0}>{!known && !observations.length ? <p className="muted">读数与阈值加载后，在这里查看需要关注的指标。</p> : !observations.length ? <div className="healthy-state"><CircleCheck size={32} /><h3>{stale ? '最近读数在适宜范围' : '当前环境保持适宜'}</h3><p>持续留意环境变化与设备上报。</p></div> : <ul className="attention-list">{observations.map(key => { const status = getSensorStatus(data.latest?.[key], data.ranges[key]); return <li key={key}><span className={`attention-dot state-${status.state}`} /><div><strong>{METRICS[key].name}<span>{formatValue(data.latest?.[key])} {METRICS[key].unit}</span></strong><p>{status.text}{alertModel.summary?.active_metrics.includes(key) && <span className="observation-alert">告警中</span>}</p></div></li>; })}</ul>}</div></section></aside></div>
    </>}<footer className="dashboard-footer"><span><span className="status-dot" /> 智农云枢 · 智慧农业监测系统</span></footer></main></div>
    <AssistantCapsule onOpen={() => setPanel('ai')} />
    {panel && <Modal title={titles[panel]} onClose={() => setPanel(null)} wide={panel === 'logs'}><Suspense fallback={<div className="empty-state">正在加载…</div>}>{panel === 'ai' ? <ChatPanel messages={messages} onMessages={setMessages} /> : panel === 'logs' ? <LogsPanel logs={logs} onClear={clearLogs} /> : <SettingsPanel />}</Suspense></Modal>}
  </div>;
}
export default Dashboard;
