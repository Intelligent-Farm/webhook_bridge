import { Bell, Activity, ChartNoAxesCombined, FileText, Leaf, LogOut, PanelLeftClose, PanelLeftOpen, Settings, Sprout, WandSparkles } from 'lucide-react';
import { useSidebar } from '../../hooks/useSidebar';
import { useState } from 'react';
export type Panel = 'ai' | 'settings' | null;
export type DashboardView = 'overview' | 'trends' | 'alerts' | 'logs';
export function Sidebar({ username, onPanel, onLogout, busy, view, onView, alertCount = null }: { alertCount?: number | null; view: DashboardView; onView: (view: DashboardView) => void; username: string; onPanel: (panel: Panel) => void; onLogout: () => void; busy: boolean }) {
  const { width, collapsed, resize, toggle } = useSidebar();
  const [dragging, setDragging] = useState(false);
  return <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${dragging ? 'is-resizing' : ''}`} style={{ width: collapsed ? 76 : width }}>
    <a href="#overview" className="brand" onClick={event => { event.preventDefault(); onView('overview'); }}><span className="brand-mark"><Leaf size={22} /></span><span className="sidebar-label">智农云枢<small>AGROPULSE</small></span></a>
    <div className="workspace"><span className="workspace-icon"><Sprout size={20} /></span><div className="sidebar-label"><strong>温室监测</strong><small>环境数据工作台</small></div></div>
    <nav aria-label="主导航"><span className="nav-caption sidebar-label">工作空间</span>
      <a href="#overview" className={`nav-item ${view === 'overview' ? 'active' : ''}`} aria-current={view === 'overview' ? 'page' : undefined} onClick={event => { event.preventDefault(); onView('overview'); }} title="监测概览"><Activity size={19} /><span className="sidebar-label">监测概览</span></a>
      <button className={`nav-item ${view === 'trends' ? 'active' : ''}`} aria-current={view === 'trends' ? 'page' : undefined} onClick={() => onView('trends')} title="全部趋势"><ChartNoAxesCombined size={19} /><span className="sidebar-label">全部趋势</span></button>
      <button className={`nav-item alert-nav ${view === 'alerts' ? 'active' : ''}`} aria-current={view === 'alerts' ? 'page' : undefined} onClick={() => onView('alerts')} title="告警中心" aria-label={`告警中心，${alertCount ?? '未知'} 条待确认`}><Bell size={19} /><span className="sidebar-label">告警中心</span>{alertCount !== null && alertCount > 0 && <span className="alert-count">{alertCount > 99 ? '99+' : alertCount}</span>}</button>
      <button className={`nav-item ${view === 'logs' ? 'active' : ''}`} aria-current={view === 'logs' ? 'page' : undefined} onClick={() => onView('logs')} title="监测日志"><FileText size={19} /><span className="sidebar-label">监测日志</span></button>
      <button className="nav-item" onClick={() => onPanel('ai')} title="AI 农事助手"><WandSparkles size={19} /><span className="sidebar-label">AI 农事助手</span></button>
    </nav>
    <div className="sidebar-bottom">
      <button className="nav-item" onClick={() => onPanel('settings')} title="账户设置"><Settings size={19} /><span className="sidebar-label">账户设置</span></button>
      <div className="user-row"><span className="avatar">{username.slice(0, 1).toUpperCase()}</span><div className="sidebar-label user-name"><strong>{username}</strong><small>当前登录账户</small></div><button className="icon-button logout-button" aria-label="退出登录" title="退出登录" disabled={busy} onClick={onLogout}><LogOut size={17} /></button></div>
      <button className="sidebar-collapse" onClick={toggle} aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}>{collapsed ? <PanelLeftOpen size={18} /> : <><PanelLeftClose size={18} /><span>折叠侧边栏</span><kbd>‹</kbd></>}</button>
    </div>
    {!collapsed && <div className="sidebar-resizer" role="separator" aria-label="调整侧边栏宽度" aria-orientation="vertical" aria-valuemin={200} aria-valuemax={336} aria-valuenow={width} tabIndex={0}
      onPointerDown={e => { e.preventDefault(); setDragging(true); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX); }}
      onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
      onLostPointerCapture={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => resize(232)}
      onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); resize(e.key === 'Home' ? 200 : e.key === 'End' ? 336 : width + (e.key === 'ArrowRight' ? 16 : -16)); } }} />}
  </aside>;
}
