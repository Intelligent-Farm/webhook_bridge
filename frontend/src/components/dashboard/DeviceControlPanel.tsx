import { useEffect, useState } from 'react';
import { Droplets, FlaskConical, Power, SlidersHorizontal, Sun, Wind } from 'lucide-react';
import type { AutomationRule, DeviceAckEvent, DeviceName, DeviceState } from '../../api/devices';
import { ACK_TIMEOUT_MS, useDeviceControl } from '../../hooks/useDeviceControl';
import type { DeviceControlModel } from '../../hooks/useDeviceControl';
import { METRICS } from '../../lib/sensors';
import { Modal } from '../Modal';
import { AutomationRulesPanel } from './AutomationRulesPanel';
import { DeviceHistoryPanel } from './DeviceHistoryPanel';

const devices = [
  { id: 'fan', label: '通风风机', detail: '温室空气循环', icon: Wind },
  { id: 'pump', label: '灌溉水泵', detail: '土壤补水供给', icon: Droplets },
  { id: 'light', label: '补光灯', detail: '作物光照补充', icon: Sun },
  { id: 'valve', label: '电磁阀', detail: '灌溉管路控制', icon: FlaskConical },
  { id: 'relay', label: '扩展继电器', detail: '外接设备回路', icon: Power },
] as const;

interface DeviceControlPanelProps {
  model?: DeviceControlModel;
  onCommand?: (message: string, failed?: boolean) => void;
  latestAck?: DeviceAckEvent | null;
  ackTimeoutMs?: number;
}

function summarizeRule(rule: AutomationRule): string {
  const meta = METRICS[rule.metric];
  const shortName = meta?.name ?? rule.metric;
  const unit = meta?.unit ?? '';
  if (rule.direction === 'below') {
    return `${shortName} <${rule.trigger_threshold}${unit}开 / >${rule.release_threshold}${unit}关`;
  }
  return `${shortName} >${rule.trigger_threshold}${unit}开 / <${rule.release_threshold}${unit}关`;
}

export function DeviceControlPanel({
  model: externalModel,
  onCommand,
  latestAck,
  ackTimeoutMs = ACK_TIMEOUT_MS,
}: DeviceControlPanelProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const localModel = useDeviceControl({
    onLog: onCommand ? (message, level) => onCommand(message, level === 'error') : undefined,
    ackTimeoutMs,
    autoLoad: false,
    enabled: !externalModel,
  });
  const model = externalModel ?? localModel;
  const isAuto = model.mode === 'auto';
  const enabledRules = model.rules.filter(rule => rule.enabled);

  useEffect(() => {
    if (!externalModel && latestAck) {
      localModel.onDeviceAck(latestAck, true);
    }
  }, [externalModel, latestAck, localModel.onDeviceAck]);

  function statusText(device: DeviceName, state: DeviceState | undefined) {
    const status = model.ackStatus[device];
    if (status === 'confirmed' && state !== undefined) {
      return `硬件已确认：${state === 1 ? '开启' : '关闭'}`;
    }
    if (status === 'failed') {
      return '硬件执行失败';
    }
    if (status === 'timeout') {
      return '未收到硬件回执';
    }
    if (state === undefined) {
      return '尚未下发';
    }
    return `最近下发：${state === 1 ? '开启' : '关闭'}`;
  }

  return <section className="surface device-control-panel" aria-labelledby="device-control-heading">
    <header className="section-heading device-panel-header">
      <div className="device-heading-title">
        <h2 id="device-control-heading">远程设备</h2>
        <span className={`device-mode-badge ${isAuto ? 'is-auto' : ''}`}>
          {isAuto ? `自动联动 · ${enabledRules.length} 条规则` : '手动控制'}
        </span>
      </div>
      <div className="device-header-actions">
        <div className="mode-toggle" role="group" aria-label="设备控制模式切换">
          <button
            type="button"
            className={!isAuto ? 'is-active' : ''}
            aria-pressed={!isAuto}
            disabled={model.modeBusy}
            onClick={() => void model.setMode('manual')}
          >
            手动
          </button>
          <button
            type="button"
            className={isAuto ? 'is-active' : ''}
            aria-pressed={isAuto}
            disabled={model.modeBusy}
            onClick={() => void model.setMode('auto')}
          >
            自动
          </button>
        </div>
        <button type="button" className="text-button device-action-link" onClick={() => setRulesOpen(true)}>
          <SlidersHorizontal size={13} />
          联动规则
        </button>
        <button type="button" className="text-button device-action-link" onClick={() => setHistoryOpen(true)}>
          控制记录
        </button>
      </div>
    </header>
    <p className="device-notice" aria-live="polite">{model.notice}</p>
    <div className="device-grid">{devices.map(device => {
      const state = model.states[device.id];
      const active = state === 1;
      const busy = model.pending === device.id;
      const Icon = device.icon;
      const boundRules = enabledRules.filter(rule => rule.device === device.id);
      return <article className={`device-card ${active ? 'is-on' : ''} ${isAuto ? 'is-auto-locked' : ''}`} key={device.id} aria-label={`${device.label}控制`}>
        <span className="device-icon"><Icon size={21} /></span>
        <div className="device-copy">
          <strong>{device.label}</strong>
          <small>{device.detail}</small>
          <span>{statusText(device.id, state)}</span>
          {boundRules.map(rule => (
            <em className="device-rule-chip" key={rule.id}>{summarizeRule(rule)}</em>
          ))}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label={`${active ? '关闭' : '开启'}${device.label}`}
          title={isAuto ? '当前为自动模式，切换至手动模式后可人工操作' : undefined}
          className="device-switch"
          disabled={model.pending !== null || isAuto}
          onClick={() => void model.toggle(device.id, device.label)}
        >
          <span />{busy && <i />}
        </button>
      </article>;
    })}</div>
    <footer className="device-footer">
      <span>{isAuto ? '自动模式由阈值回差规则托管，切换手动可人工接管' : '硬件执行后自动回传确认状态'}</span>
    </footer>
    {rulesOpen && (
      <Modal title="智能阈值联动规则" wide onClose={() => setRulesOpen(false)}>
        <AutomationRulesPanel
          onSaved={config => model.applyAutomationConfig(config)}
          onClose={() => setRulesOpen(false)}
        />
      </Modal>
    )}
    {historyOpen && (
      <Modal title="设备控制记录" wide onClose={() => setHistoryOpen(false)}>
        <DeviceHistoryPanel />
      </Modal>
    )}
  </section>;
}
