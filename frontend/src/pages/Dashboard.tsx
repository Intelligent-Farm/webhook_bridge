import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ArrowRight, CircleCheck, Clock3, Download, Radio, RefreshCw, TriangleAlert, Wifi, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { useAlerts } from '../hooks/useAlerts';
import { useDeviceControl } from '../hooks/useDeviceControl';
import type { AlertTrendRange } from '../types/alerts';
import { useDashboardData } from '../hooks/useDashboardData';
import { useLogs } from '../hooks/useLogs';
import { Sidebar } from '../components/dashboard/Sidebar';
import type { DashboardView, Panel } from '../components/dashboard/Sidebar';
import { SensorCard } from '../components/dashboard/SensorCard';
import { AssistantCapsule } from '../components/dashboard/AssistantCapsule';
import { ThemeToggle } from '../components/ThemeToggle';
import { Modal } from '../components/Modal';
import {
  SENSOR_KEYS,
  SENSOR_HEALTH_CHANNEL_COUNT,
  NODE_OFFLINE_THRESHOLD_MS,
  METRICS,
  countHealthyChannels,
  formatRelativeAge,
  formatTime,
  formatValue,
  getSensorStatus,
  isMetricHealthy,
  timestamp,
} from '../lib/sensors';
import { errorMessage } from '../lib/errors';
import { sensorApi } from '../api/sensor';
import type { ChatMessage, SensorKey } from '../types';

const DeviceControlPanel = lazy(() => import('../components/dashboard/DeviceControlPanel').then(module => ({ default: module.DeviceControlPanel })));
const AlertCenter = lazy(() => import('../components/dashboard/AlertCenter').then(module => ({ default: module.AlertCenter })));
const AllTrends = lazy(() => import('../components/dashboard/AllTrends').then(module => ({ default: module.AllTrends })));
const ChatPanel = lazy(() => import('../components/dashboard/ChatPanel').then(module => ({ default: module.ChatPanel })));
const SettingsPanel = lazy(() => import('../components/dashboard/SettingsPanel').then(module => ({ default: module.SettingsPanel })));
const LogsPanel = lazy(() => import('../components/dashboard/LogsPanel').then(module => ({ default: module.LogsPanel })));

export function Dashboard() {
  const { user, logout } = useAuth();
  const { logs, addLog, clearLogs } = useLogs(String(user?.id ?? user?.username));
  const [view, setView] = useState<DashboardView>('overview');
  const alertModel = useAlerts(() => setView('alerts'));
  const deviceModel = useDeviceControl({ onLog: (message, level) => addLog(message, level) });
  const handleStreamConnect = useCallback(() => {
    alertModel.refresh();
    deviceModel.refresh();
  }, [alertModel.refresh, deviceModel.refresh]);
  const data = useDashboardData(
    reading => addLog(`收到传感器数据：温度 ${formatValue(reading.temp)} ℃ · 空气湿度 ${formatValue(reading.air_humi)}% · 土壤湿度 ${formatValue(reading.soil_humi)}%`, 'stream'),
    alertModel.onAlerts,
    handleStreamConnect,
    deviceModel.onDeviceAck,
    deviceModel.onDeviceCommand,
    deviceModel.onAutomationUpdate,
  );
  const [trendFocus, setTrendFocus] = useState<SensorKey | null>(null);
  const [trendRange, setTrendRange] = useState<AlertTrendRange | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(Date.now());
  const previousStatus = useRef('');
  const previousNodeState = useRef<'waiting' | 'online' | 'offline'>('waiting');

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (previousStatus.current === data.status) return;
    previousStatus.current = data.status;
    addLog(
      data.status === 'connected' ? '实时数据连接已建立' : data.status === 'connecting' ? '正在连接实时数据' : '实时连接断开，正在自动重试',
      data.status === 'disconnected' ? 'warn' : 'info',
    );
  }, [data.status, addLog]);

  const latestTs = data.latest ? timestamp(data.latest.time) : NaN;
  const ageMs = Number.isFinite(latestTs) ? Math.max(0, now - latestTs) : NaN;
  const nodeState: 'waiting' | 'online' | 'offline' = !data.latest
    ? 'waiting'
    : !Number.isFinite(latestTs) || ageMs > NODE_OFFLINE_THRESHOLD_MS
      ? 'offline'
      : 'online';
  const stale = nodeState === 'offline';

  useEffect(() => {
    const prev = previousNodeState.current;
    previousNodeState.current = nodeState;
    if (prev === 'online' && nodeState === 'offline') {
      addLog('采集节点超过 15 秒未上报新数据，已判定离线', 'warn');
      toast.warning('采集节点已离线，请检查供电或无线链路');
    } else if (prev === 'offline' && nodeState === 'online') {
      addLog('采集节点已恢复在线上报', 'info');
    }
  }, [nodeState, addLog]);

  const healthMask = data.latest?.health_mask;
  const healthyChannels = countHealthyChannels(healthMask);
  const faultedMetrics = SENSOR_KEYS.filter(key => !isMetricHealthy(key, healthMask));
  const alerts = SENSOR_KEYS.filter(
    key => isMetricHealthy(key, healthMask) && ['warning', 'alert'].includes(getSensorStatus(data.latest?.[key], data.ranges[key]).state),
  );
  const observations = SENSOR_KEYS.filter(
    key => faultedMetrics.includes(key) || alerts.includes(key) || alertModel.summary?.active_metrics.includes(key),
  );
  const known = SENSOR_KEYS.filter(
    key => isMetricHealthy(key, healthMask) && getSensorStatus(data.latest?.[key], data.ranges[key]).state !== 'unknown',
  ).length;

  async function signOut() {
    setLeaving(true);
    try {
      await logout();
    } catch (e) {
      toast.error(errorMessage(e));
      setLeaving(false);
    }
  }

  const titles = { ai: 'AI 农事助手', logs: '运行日志', settings: '账户设置' };
  const nodePillText =
    nodeState === 'online'
      ? `节点在线 · ${formatRelativeAge(data.latest?.time, now)}`
      : nodeState === 'offline'
        ? `节点离线 · 已失联 ${formatRelativeAge(data.latest?.time, now, true)}`
        : '等待节点上报';

  const summaryStatusText = !data.latest
    ? '等待有效读数'
    : stale
      ? '采集节点离线'
      : faultedMetrics.length && alerts.length
        ? `${alerts.length} 项告警 · ${faultedMetrics.length} 项故障`
        : faultedMetrics.length
          ? `${faultedMetrics.length} 项传感器故障`
          : alerts.length
            ? `${alerts.length} 项需要关注`
            : known < 6
              ? '部分指标缺失'
              : '各项指标适宜';

  return (
    <div className="app-shell">
      <a href="#overview" className="skip-link">跳转到监测内容</a>
      <Sidebar
        username={user?.username ?? ''}
        view={view}
        alertCount={alertModel.summary?.unconfirmed ?? null}
        onView={next => {
          setTrendFocus(null);
          setTrendRange(null);
          setView(next);
          document.getElementById('overview')?.scrollIntoView?.({ block: 'start' });
        }}
        onPanel={setPanel}
        onLogout={() => void signOut()}
        busy={leaving}
      />
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            工作空间 <span>/</span> <strong>{view === 'trends' ? '全部趋势' : view === 'alerts' ? '告警中心' : '监测概览'}</strong>
          </div>
          <div className="toolbar">
            <span
              className={`node-pill ${nodeState}`}
              title={
                nodeState === 'offline'
                  ? '超过 15 秒未收到采集节点上报，请检查节点或网关连接'
                  : healthyChannels !== null
                    ? `硬件传感通道健康：${healthyChannels}/${SENSOR_HEALTH_CHANNEL_COUNT}`
                    : '采集节点实时心跳状态（15 秒超时判定离线）'
              }
            >
              <Radio size={14} />
              {nodePillText}
            </span>
            <span className={`connection ${data.status}`} title="服务器实时推送连接状态">
              {data.status === 'connected' ? <Wifi size={15} /> : <WifiOff size={15} />}
              {data.status === 'connected' ? '实时连接' : data.status === 'connecting' ? '正在连接' : '等待重连'}
            </span>
            <button
              className="icon-button alert-bell"
              title="告警通知"
              aria-label={`告警通知，${alertModel.summary?.unconfirmed ?? '未知'} 条待确认`}
              onClick={() => setView('alerts')}
            >
              <Bell size={19} />
              {!!alertModel.summary?.unconfirmed && (
                <span className="alert-count">{alertModel.summary.unconfirmed > 99 ? '99+' : alertModel.summary.unconfirmed}</span>
              )}
            </button>
            <ThemeToggle />
          </div>
        </header>
        <main key={view} id="overview" className="dashboard-main">
          {view === 'alerts' ? (
            <Suspense fallback={<div className="surface empty-state">正在加载告警中心…</div>}>
              <AlertCenter
                model={alertModel}
                onTrend={(metric, range) => {
                  setTrendFocus(metric);
                  setTrendRange(range);
                  setView('trends');
                }}
              />
            </Suspense>
          ) : view === 'trends' ? (
            <>
              <header className="page-heading">
                <div>
                  <div className="eyebrow">ENVIRONMENT TRENDS</div>
                  <h1>全部环境趋势</h1>
                  <p>点击任意图表卡片，放大查看环境变化。</p>
                </div>
              </header>
              <Suspense fallback={<div className="surface empty-state">正在加载趋势图…</div>}>
                <AllTrends live={data.liveData} initialExpanded={trendFocus} initialRange={trendRange} />
              </Suspense>
            </>
          ) : (
            <>
              <header className="page-heading">
                <div>
                  <div className="eyebrow">GROW WITH INSIGHT</div>
                  <h1>
                    把每一刻生长，尽收眼底<span>。</span>
                  </h1>
                  <p>
                    温室环境概览 <span className="separator">/</span>{' '}
                    {new Date(now).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}
                  </p>
                </div>
                <div className="toolbar page-actions">
                  <a className="button" href={sensorApi.getExportUrl({ fields: SENSOR_KEYS })}>
                    <Download size={16} />
                    导出全部指标
                  </a>
                  <button className="button primary" disabled={data.loading} onClick={() => void data.refresh()}>
                    <RefreshCw size={16} className={data.loading ? 'spin' : ''} />
                    刷新数据
                  </button>
                </div>
              </header>
              {!!data.errors.length && (
                <div className="error-box" role="alert">
                  {data.errors.join('；')}
                  <button className="text-button" onClick={() => void data.refresh()}>
                    重试
                  </button>
                </div>
              )}
              <section className="overview-strip" aria-label="监测状态摘要">
                <div className="overview-item">
                  <span className={`summary-icon${stale ? ' danger' : faultedMetrics.length ? ' amber' : ''}`}>
                    {stale || faultedMetrics.length ? <TriangleAlert size={21} /> : <CircleCheck size={21} />}
                  </span>
                  <div>
                    <small>环境与节点状态</small>
                    <strong className={stale ? 'danger-text' : ''}>{summaryStatusText}</strong>
                  </div>
                </div>
                <div className="overview-item">
                  <span className="summary-icon amber">
                    <TriangleAlert size={21} />
                  </span>
                  <div>
                    <small>{healthyChannels !== null ? '关注指标 / 传感通道' : '关注指标 / 已知指标'}</small>
                    <strong>
                      {alerts.length}
                      <span>
                        {healthyChannels !== null ? ` / 通道 ${healthyChannels}/${SENSOR_HEALTH_CHANNEL_COUNT}` : ` / ${known}`}
                      </span>
                    </strong>
                  </div>
                </div>
                <div className="overview-item last-reading">
                  <span className={`summary-icon${stale ? ' danger' : ''}`}>
                    <Clock3 size={21} />
                  </span>
                  <div>
                    <small>最近一次上报</small>
                    <strong className={stale ? 'danger-text' : ''}>
                      {formatTime(data.latest?.time)}
                      {data.latest && (
                        <span> · {stale ? `已失联 ${formatRelativeAge(data.latest.time, now, true)}` : formatRelativeAge(data.latest.time, now)}</span>
                      )}
                    </strong>
                  </div>
                </div>
              </section>
              {stale && (
                <p className="stale-notice offline-notice" role="status">
                  采集节点超过 15 秒未上报新数据（已失联 {formatRelativeAge(data.latest?.time, now, true)}）。以下保留最近缓存读数，请检查采集节点或网关供电与无线连接。
                </p>
              )}
              {!data.latest && !data.loading && !data.errors.length && (
                <p className="stale-notice">尚未收到传感器数据。设备上报后，读数会自动显示。</p>
              )}
              <section aria-labelledby="sensors-heading">
                <div className="section-heading sensor-heading">
                  <div>
                    <h2 id="sensors-heading">
                      实时环境<span className="count-badge">6 项指标</span>
                      {healthyChannels !== null && (
                        <span className={`count-badge${healthyChannels < SENSOR_HEALTH_CHANNEL_COUNT ? ' is-warn' : ' is-good'}`}>
                          传感 {healthyChannels}/{SENSOR_HEALTH_CHANNEL_COUNT} 正常
                        </span>
                      )}
                    </h2>
                  </div>
                  <span className="muted small-text">
                    点击卡片，查看对应趋势 <ArrowRight size={14} />
                  </span>
                </div>
                <div className="sensor-grid">
                  {SENSOR_KEYS.map(key => (
                    <SensorCard
                      key={key}
                      metric={key}
                      value={data.latest?.[key]}
                      range={data.ranges[key]}
                      stats={data.stats[key]}
                      faulted={!isMetricHealthy(key, healthMask)}
                      onClick={() => {
                        setTrendFocus(key);
                        setTrendRange(null);
                        setView('trends');
                        document.getElementById('overview')?.scrollIntoView?.({ block: 'start' });
                      }}
                    />
                  ))}
                </div>
              </section>
              <div className="analysis-grid">
                <Suspense fallback={<div className="surface empty-state">正在加载设备控制…</div>}>
                  <DeviceControlPanel model={deviceModel} />
                </Suspense>
                <aside className="insights-column">
                  <section className="surface attention-panel">
                    <div className="section-heading">
                      <h2>环境观察</h2>
                      <button className="text-button" onClick={() => setView('alerts')}>
                        查看告警
                      </button>
                    </div>
                    <div className="attention-panel-scroll" role="region" aria-label="环境观察消息" tabIndex={0}>
                      {!known && !observations.length ? (
                        <p className="muted">读数与阈值加载后，在这里查看需要关注的指标。</p>
                      ) : !observations.length ? (
                        <div className="healthy-state">
                          <CircleCheck size={32} />
                          <h3>{stale ? '最近读数在适宜范围' : '当前环境保持适宜'}</h3>
                          <p>持续留意环境变化与设备上报。</p>
                        </div>
                      ) : (
                        <ul className="attention-list">
                          {observations.map(key => {
                            const faulted = faultedMetrics.includes(key);
                            if (faulted) {
                              return (
                                <li key={key}>
                                  <span className="attention-dot state-fault" />
                                  <div>
                                    <strong>
                                      {METRICS[key].name}
                                      <span>未接入 / 故障</span>
                                    </strong>
                                    <p>传感器通信故障或未接线，已跳过自动联动与阈值告警</p>
                                  </div>
                                </li>
                              );
                            }
                            const status = getSensorStatus(data.latest?.[key], data.ranges[key]);
                            return (
                              <li key={key}>
                                <span className={`attention-dot state-${status.state}`} />
                                <div>
                                  <strong>
                                    {METRICS[key].name}
                                    <span>
                                      {formatValue(data.latest?.[key])} {METRICS[key].unit}
                                    </span>
                                  </strong>
                                  <p>
                                    {status.text}
                                    {alertModel.summary?.active_metrics.includes(key) && <span className="observation-alert">告警中</span>}
                                  </p>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </section>
                </aside>
              </div>
            </>
          )}
          <footer className="dashboard-footer">
            <span>
              <span className="status-dot" /> 智农云枢 · 智慧农业监测系统
            </span>
          </footer>
        </main>
      </div>
      <AssistantCapsule onOpen={() => setPanel('ai')} />
      {panel && (
        <Modal title={titles[panel]} onClose={() => setPanel(null)} wide={panel === 'logs'}>
          <Suspense fallback={<div className="empty-state">正在加载…</div>}>
            {panel === 'ai' ? <ChatPanel messages={messages} onMessages={setMessages} /> : panel === 'logs' ? <LogsPanel logs={logs} onClear={clearLogs} /> : <SettingsPanel />}
          </Suspense>
        </Modal>
      )}
    </div>
  );
}
export default Dashboard;
