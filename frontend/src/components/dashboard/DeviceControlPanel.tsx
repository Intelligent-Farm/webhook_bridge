import { useEffect, useState } from 'react';
import { Droplets, FlaskConical, Power, Sun, Wind } from 'lucide-react';
import { toast } from 'sonner';
import { deviceApi } from '../../api/devices';
import type { DeviceAckEvent, DeviceName, DeviceState } from '../../api/devices';
import { errorMessage } from '../../lib/errors';

const devices = [
  { id: 'fan', label: '通风风机', detail: '温室空气循环', icon: Wind },
  { id: 'pump', label: '灌溉水泵', detail: '土壤补水供给', icon: Droplets },
  { id: 'light', label: '补光灯', detail: '作物光照补充', icon: Sun },
  { id: 'valve', label: '电磁阀', detail: '灌溉管路控制', icon: FlaskConical },
  { id: 'relay', label: '扩展继电器', detail: '外接设备回路', icon: Power },
] as const;

const deviceLabels: Record<DeviceName, string> = {
  fan: '通风风机',
  pump: '灌溉水泵',
  light: '补光灯',
  valve: '电磁阀',
  relay: '扩展继电器',
};

type AckBadgeState = 'pending' | 'confirmed' | 'failed';

interface DeviceControlPanelProps {
  onCommand?: (message: string, failed?: boolean) => void;
  acks?: Partial<Record<DeviceName, DeviceAckEvent>>;
  latestAck?: DeviceAckEvent | null;
}

export function DeviceControlPanel({ onCommand, acks, latestAck }: DeviceControlPanelProps) {
  const [states, setStates] = useState<Partial<Record<DeviceName, DeviceState>>>({});
  const [ackStatus, setAckStatus] = useState<Partial<Record<DeviceName, AckBadgeState>>>({});
  const [pending, setPending] = useState<DeviceName | null>(null);
  const [notice, setNotice] = useState('选择设备开关，下发单设备控制指令');

  useEffect(() => {
    if (!acks) return;
    setStates(previous => {
      const next = { ...previous };
      for (const key of Object.keys(acks) as DeviceName[]) {
        const ack = acks[key];
        if (ack && ack.ok) next[key] = ack.state;
      }
      return next;
    });
    setAckStatus(previous => {
      const next = { ...previous };
      for (const key of Object.keys(acks) as DeviceName[]) {
        const ack = acks[key];
        if (ack) next[key] = ack.ok ? 'confirmed' : 'failed';
      }
      return next;
    });
  }, [acks]);

  useEffect(() => {
    if (!latestAck) return;
    const label = deviceLabels[latestAck.device];
    if (latestAck.ok) {
      setStates(previous => ({ ...previous, [latestAck.device]: latestAck.state }));
      setAckStatus(previous => ({ ...previous, [latestAck.device]: 'confirmed' }));
      setNotice(`${label}硬件已确认${latestAck.state ? '开启' : '关闭'}`);
    } else {
      setAckStatus(previous => ({ ...previous, [latestAck.device]: 'failed' }));
      setNotice(`${label}硬件执行失败`);
    }
  }, [latestAck]);

  async function toggle(device: DeviceName, label: string) {
    if (pending) return;
    const next: DeviceState = states[device] === 1 ? 0 : 1;
    setPending(device);
    setNotice(`正在${next ? '开启' : '关闭'}${label}…`);
    try {
      await deviceApi.control(device, next);
      setStates(previous => ({ ...previous, [device]: next }));
      setAckStatus(previous => ({ ...previous, [device]: 'pending' }));
      const message = `${label}${next ? '开启' : '关闭'}指令已发布`;
      setNotice(message);
      onCommand?.(message);
      toast.success(message);
    } catch (error) {
      const message = `${label}指令发送失败：${errorMessage(error)}`;
      setNotice(message);
      onCommand?.(message, true);
      toast.error(message);
    } finally {
      setPending(null);
    }
  }

  function statusText(device: DeviceName, state: DeviceState | undefined) {
    const status = ackStatus[device];
    if (status === 'confirmed' && state !== undefined) {
      return `硬件已确认：${state === 1 ? '开启' : '关闭'}`;
    }
    if (status === 'failed') {
      return '硬件执行失败';
    }
    if (state === undefined) {
      return '尚未下发';
    }
    return `最近下发：${state === 1 ? '开启' : '关闭'}`;
  }

  return <section className="surface device-control-panel" aria-labelledby="device-control-heading">
    <header className="section-heading"><div><h2 id="device-control-heading">远程设备</h2></div></header>
    <p className="device-notice" aria-live="polite">{notice}</p>
    <div className="device-grid">{devices.map(device => {
      const state = states[device.id];
      const active = state === 1;
      const busy = pending === device.id;
      const Icon = device.icon;
      return <article className={`device-card ${active ? 'is-on' : ''}`} key={device.id} aria-label={`${device.label}控制`}>
        <span className="device-icon"><Icon size={21} /></span>
        <div className="device-copy"><strong>{device.label}</strong><small>{device.detail}</small><span>{statusText(device.id, state)}</span></div>
        <button type="button" role="switch" aria-checked={active} aria-label={`${active ? '关闭' : '开启'}${device.label}`} className="device-switch" disabled={pending !== null} onClick={() => void toggle(device.id, device.label)}><span />{busy && <i />}</button>
      </article>;
    })}</div>
    <footer className="device-footer"><span>硬件执行后自动回传确认状态</span></footer>
  </section>;
}
