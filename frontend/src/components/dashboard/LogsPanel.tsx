import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { LogEntry } from '../../types';
export function LogsPanel({ logs, onClear }: { logs: LogEntry[]; onClear: () => void }) {
  const [confirm, setConfirm] = useState(false);
  function download() {
    const text = logs.map(log => `[${log.timestamp}] [${log.level}] ${log.message}`).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'agropulse-session.log'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="logs-panel"><div className="logs-toolbar"><p className="muted">当前账户在本浏览器的最近 200 条运行记录</p><div className="toolbar"><button className="button small" disabled={!logs.length} onClick={download}><Download size={15} />导出日志</button><button className="button small" disabled={!logs.length} onClick={() => setConfirm(true)}><Trash2 size={15} />清空</button></div></div>{confirm && <div className="inline-confirm">清空本浏览器保存的日志？<button className="button small" onClick={() => { onClear(); setConfirm(false); }}>确认清空</button><button className="button small" onClick={() => setConfirm(false)}>取消</button></div>}<div className="log-list">{!logs.length ? <div className="empty-state">暂无运行记录</div> : [...logs].reverse().map(log => <div className="log-line" key={log.id}><time>{new Date(log.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}</time><span className={`log-level ${log.level}`}>{log.level.toUpperCase()}</span><p>{log.message}</p></div>)}</div></div>;
}
