import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { deviceApi } from '../../api/devices';
import type { ControlSource, DeviceControlLogItem, DeviceName } from '../../api/devices';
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

const SOURCE_FILTER_OPTIONS: Array<{ value: '' | ControlSource; label: string }> = [
  { value: '', label: '全部来源' },
  { value: 'auto', label: '自动联动' },
  { value: 'manual', label: '人工下发' },
  { value: 'hardware', label: '硬件回执' },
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
    if (item.source === 'auto') {
      const detail = item.reason ? ` · ${item.reason}` : item.actor ? `（规则：${item.actor}）` : '';
      return `${name} · 自动联动${action}${detail}`;
    }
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
  const [sourceFilter, setSourceFilter] = useState<'' | ControlSource>('');
  const [items, setItems] = useState<DeviceControlLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (selectedDevice: '' | DeviceName, selectedSource: '' | ControlSource) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const rows = await deviceApi.getHistory(
        {
          device: selectedDevice || undefined,
          source: selectedSource || undefined,
          limit: 50,
        },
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
    void load(filter, sourceFilter);
    return () => controllerRef.current?.abort();
  }, [filter, sourceFilter, load]);

  return (
    <div className="logs-panel">
      <div className="logs-toolbar">
        <p className="muted">服务端保存的最近 50 条指令下发（人工 / 自动联动）与硬件回执记录</p>
        <div className="toolbar">
          <select
            aria-label="按来源筛选控制记录"
            className="button small"
            value={sourceFilter}
            onChange={event => setSourceFilter(event.target.value as '' | ControlSource)}
          >
            {SOURCE_FILTER_OPTIONS.map(option => (
              <option key={option.value || 'all-source'} value={option.value}>{option.label}</option>
            ))}
          </select>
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
            onClick={() => void load(filter, sourceFilter)}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
          <button type="button" className="text-button" onClick={() => void load(filter, sourceFilter)}>重试</button>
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
            const isAuto = !isAck && item.source === 'auto';
            const badgeClass = isAck && !item.ok
              ? 'log-level error'
              : isAuto
                ? 'log-level auto'
                : 'log-level';
            const badgeText = isAck
              ? (item.ok ? '硬件确认' : '执行失败')
              : isAuto
                ? '自动联动'
                : '人工下发';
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
