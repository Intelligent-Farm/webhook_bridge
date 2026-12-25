import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { deviceApi } from '../../api/devices';
import type { DeviceControlLogItem, DeviceName } from '../../api/devices';
import { DEVICE_LABELS } from '../../hooks/useDeviceControl';
import { errorMessage } from '../../lib/errors';

const FILTER_OPTIONS: Array<{ value: '' | DeviceName; label: string }> = [
  { value: '', label: '全部设备' },
  { value: 'fan', label: '通风风机' },
  { value: 'pump', label: '灌溉水泵' },
  { value: 'light', label: '补光灯' },
  { value: 'valve', label: '电磁阀' },
  { value: 'relay', label: '扩展继电器' },
];

function formatRecordTime(value: string | null) {
  if (!value) return '--';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function describeRecord(item: DeviceControlLogItem) {
  const name = DEVICE_LABELS[item.device] ?? item.device;
  const action = item.state === 1 ? '开启' : '关闭';
  if (item.event_type === 'command') {
    const actor = item.actor ? `（操作人：${item.actor}）` : '';
    return `${name} · 下发${action}${actor}`;
  }
  if (item.ok) {
    return `${name} · 硬件已确认${action}`;
  }
  return `${name} · 硬件执行失败（目标：${action}）`;
}

export function DeviceHistoryPanel() {
  const [filter, setFilter] = useState<'' | DeviceName>('');
  const [items, setItems] = useState<DeviceControlLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (selected: '' | DeviceName) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const rows = await deviceApi.getHistory(
        { device: selected || undefined, limit: 50 },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setItems(rows);
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(errorMessage(reason));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(filter);
    return () => controllerRef.current?.abort();
  }, [filter, load]);

  return (
    <div className="logs-panel">
      <div className="logs-toolbar">
        <p className="muted">服务端保存的最近 50 条指令下发与硬件回执记录</p>
        <div className="toolbar">
          <select
            aria-label="按设备筛选控制记录"
            className="button small"
            value={filter}
            onChange={event => setFilter(event.target.value as '' | DeviceName)}
          >
            {FILTER_OPTIONS.map(option => (
              <option key={option.value || 'all'} value={option.value}>{option.label}</option>
            ))}
          </select>
          <button
            type="button"
            className="button small"
            disabled={loading}
            onClick={() => void load(filter)}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
          <button type="button" className="text-button" onClick={() => void load(filter)}>重试</button>
        </div>
      )}

      <div className="log-list">
        {loading && !items.length ? (
          <div className="empty-state">正在加载控制记录…</div>
        ) : !items.length ? (
          <div className="empty-state">暂无控制记录</div>
        ) : (
          items.map(item => {
            const isAck = item.event_type === 'ack';
            const badgeClass = isAck && !item.ok ? 'log-level error' : 'log-level';
            const badgeText = !isAck ? '下发' : item.ok ? '确认' : '失败';
            return (
              <div className="log-line" key={item.id}>
                <time>{formatRecordTime(item.created_at)}</time>
                <span className={badgeClass}>{badgeText}</span>
                <p>{describeRecord(item)}</p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
