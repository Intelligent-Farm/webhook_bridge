import { useEffect, useState } from 'react';
import { Droplets, FlaskConical, Power, Sun, Wind } from 'lucide-react';
import type { DeviceAckEvent, DeviceName, DeviceState } from '../../api/devices';
import { ACK_TIMEOUT_MS, useDeviceControl } from '../../hooks/useDeviceControl';
import type { DeviceControlModel } from '../../hooks/useDeviceControl';
import { Modal } from '../Modal';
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

export function DeviceControlPanel({
  model: externalModel,
  onCommand,
  latestAck,
  ackTimeoutMs = ACK_TIMEOUT_MS,
}: DeviceControlPanelProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const localModel = useDeviceControl({
    onLog: onCommand ? (message, level) => onCommand(message, level === 'error') : undefined,
    ackTimeoutMs,
    autoLoad: false,
    enabled: !externalModel,
  });
  const model = externalModel ?? localModel;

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
    <header className="section-heading"><div><h2 id="device-control-heading">远程设备</h2></div><button type="button" className="text-button" onClick={() => setHistoryOpen(true)}>控制记录</button></header>
    <p className="device-notice" aria-live="polite">{model.notice}</p>
    <div className="device-grid">{devices.map(device => {
      const state = model.states[device.id];
      const active = state === 1;
      const busy = model.pending === device.id;
      const Icon = device.icon;
      return <article className={`device-card ${active ? 'is-on' : ''}`} key={device.id} aria-label={`${device.label}控制`}>
        <span className="device-icon"><Icon size={21} /></span>
        <div className="device-copy"><strong>{device.label}</strong><small>{device.detail}</small><span>{statusText(device.id, state)}</span></div>
        <button type="button" role="switch" aria-checked={active} aria-label={`${active ? '关闭' : '开启'}${device.label}`} className="device-switch" disabled={model.pending !== null} onClick={() => void model.toggle(device.id, device.label)}><span />{busy && <i />}</button>
      </article>;
    })}</div>
    <footer className="device-footer"><span>硬件执行后自动回传确认状态</span></footer>
    {historyOpen && <Modal title="设备控制记录" wide onClose={() => setHistoryOpen(false)}><DeviceHistoryPanel /></Modal>}
  </section>;
}
