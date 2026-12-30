import { useState } from 'react';
import { Download } from 'lucide-react';
import { sensorApi } from '../../api/sensor';
import { METRICS, SENSOR_KEYS, localDateTime } from '../../lib/sensors';
import type { SensorKey } from '../../types';

type ExportPresetKey = '1h' | '6h' | '24h' | '7d' | '30d' | 'all' | 'custom';

const EXPORT_PRESETS: Array<{
  key: Exclude<ExportPresetKey, 'custom'>;
  label: string;
  hours?: number;
}> = [
  { key: '1h', label: '近 1 小时', hours: 1 },
  { key: '6h', label: '近 6 小时', hours: 6 },
  { key: '24h', label: '近 24 小时', hours: 24 },
  { key: '7d', label: '近 7 天', hours: 24 * 7 },
  { key: '30d', label: '近 30 天', hours: 24 * 30 },
  { key: 'all', label: '全部（最近 10,000 条）' },
];

function toLocalMinuteInput(date: Date): string {
  return localDateTime(date).slice(0, 16);
}

function toBackendTimestamp(localInput: string): string | undefined {
  if (!localInput) return undefined;
  const normalized = localInput.replace('T', ' ');
  return normalized.length === 16 ? `${normalized}:00` : normalized;
}

export function ExportDataModal({
  faultedMetrics = [],
  onClose,
}: {
  faultedMetrics?: SensorKey[];
  onClose: () => void;
}) {
  const [selectedFields, setSelectedFields] = useState<SensorKey[]>([...SENSOR_KEYS]);
  const [preset, setPreset] = useState<ExportPresetKey>('all');
  const [dates, setDates] = useState({ start: '', end: '' });

  const healthyFields = SENSOR_KEYS.filter(key => !faultedMetrics.includes(key));
  const noFields = selectedFields.length === 0;
  const dateError = !!dates.start && !!dates.end && new Date(dates.start) > new Date(dates.end);
  const canExport = !noFields && !dateError;

  function toggleField(key: SensorKey) {
    setSelectedFields(previous =>
      previous.includes(key)
        ? previous.filter(item => item !== key)
        : SENSOR_KEYS.filter(item => item === key || previous.includes(item)),
    );
  }

  function applyPreset(key: Exclude<ExportPresetKey, 'custom'>) {
    setPreset(key);
    if (key === 'all') {
      setDates({ start: '', end: '' });
      return;
    }
    const config = EXPORT_PRESETS.find(item => item.key === key);
    if (!config?.hours) return;
    const now = new Date();
    const start = new Date(now.getTime() - config.hours * 3600 * 1000);
    setDates({ start: toLocalMinuteInput(start), end: toLocalMinuteInput(now) });
  }

  const exportUrl = canExport
    ? sensorApi.getExportUrl({
        fields: selectedFields,
        start: toBackendTimestamp(dates.start),
        end: toBackendTimestamp(dates.end),
      })
    : '#';

  const rangeSummary =
    dates.start || dates.end
      ? `${dates.start ? dates.start.replace('T', ' ') : '最早'} 至 ${dates.end ? dates.end.replace('T', ' ') : '最新'}`
      : '全部最近 10,000 条';

  return (
    <div className="export-modal-body">
      <section className="export-section">
        <div className="export-section-head">
          <div>
            <h3>选择导出指标</h3>
            <p className="muted">故障通道将自动留空，不会输出伪造零值。</p>
          </div>
          <div className="export-quick-links">
            <button type="button" className="text-button" onClick={() => setSelectedFields([...SENSOR_KEYS])}>
              全选
            </button>
            {faultedMetrics.length > 0 && healthyFields.length > 0 && (
              <button type="button" className="text-button" onClick={() => setSelectedFields(healthyFields)}>
                仅选正常指标
              </button>
            )}
            <button type="button" className="text-button" onClick={() => setSelectedFields([])}>
              清空
            </button>
          </div>
        </div>
        <div className="export-fields-grid" role="group" aria-label="选择导出指标">
          {SENSOR_KEYS.map(key => {
            const checked = selectedFields.includes(key);
            const faulted = faultedMetrics.includes(key);
            return (
              <label key={key} className={`export-field-option${checked ? ' is-checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleField(key)}
                />
                <span className="export-field-dot" style={{ background: METRICS[key].color }} aria-hidden="true" />
                <span className="export-field-text">
                  <strong>{METRICS[key].name}</strong>
                  <small>{METRICS[key].unit || 'pH'}</small>
                </span>
                {faulted && <span className="sensor-fault-badge">故障</span>}
              </label>
            );
          })}
        </div>
      </section>

      <section className="export-section">
        <div className="export-section-head">
          <div>
            <h3>选择日期时间范围</h3>
            <p className="muted">可使用快捷预设或指定精确起止时间（单次最多导出 10,000 条）。</p>
          </div>
        </div>
        <div className="logs-presets" role="group" aria-label="导出快捷时间范围">
          {EXPORT_PRESETS.map(item => (
            <button
              key={item.key}
              type="button"
              className={`logs-preset-chip${preset === item.key ? ' is-active' : ''}`}
              aria-pressed={preset === item.key}
              onClick={() => applyPreset(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="export-dates-grid">
          <label>
            开始时间
            <input
              type="datetime-local"
              aria-label="导出开始时间"
              value={dates.start}
              onChange={event => {
                setPreset('custom');
                setDates(previous => ({ ...previous, start: event.target.value }));
              }}
            />
          </label>
          <label>
            结束时间
            <input
              type="datetime-local"
              aria-label="导出结束时间"
              value={dates.end}
              onChange={event => {
                setPreset('custom');
                setDates(previous => ({ ...previous, end: event.target.value }));
              }}
            />
          </label>
        </div>
      </section>

      {noFields && (
        <p role="alert" className="error-box">
          请至少选择 1 项要导出的传感器指标。
        </p>
      )}
      {dateError && (
        <p role="alert" className="error-box">
          结束时间不能早于开始时间。
        </p>
      )}

      <div className="export-summary-bar">
        <span>
          已选 <strong>{selectedFields.length}/{SENSOR_KEYS.length}</strong> 项指标 · 范围：{rangeSummary}
        </span>
      </div>

      <div className="alert-dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          取消
        </button>
        {canExport ? (
          <a
            className="button primary"
            href={exportUrl}
            download="sensor_data.csv"
            onClick={onClose}
          >
            <Download size={15} />
            下载 CSV
          </a>
        ) : (
          <button type="button" className="button primary" disabled>
            <Download size={15} />
            下载 CSV
          </button>
        )}
      </div>
    </div>
  );
}
