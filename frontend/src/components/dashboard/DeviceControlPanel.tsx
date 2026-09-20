import { useState } from 'react';
import { Droplets, FlaskConical, Power, RadioTower, Sun, Wind } from 'lucide-react';
import { toast } from 'sonner';
import { deviceApi } from '../../api/devices';
import type { DeviceName, DeviceState } from '../../api/devices';
import { errorMessage } from '../../lib/errors';

const devices = [
  { id: 'fan', label: '通风风机', detail: '温室空气循环', icon: Wind },
  { id: 'pump', label: '灌溉水泵', detail: '土壤补水供给', icon: Droplets },
  { id: 'light', label: '补光灯', detail: '作物光照补充', icon: Sun },
  { id: 'valve', label: '电磁阀', detail: '灌溉管路控制', icon: FlaskConical },
  { id: 'relay', label: '扩展继电器', detail: '外接设备回路', icon: Power },
] as const;

export function DeviceControlPanel({ onCommand }: { onCommand?: (message: string, failed?: boolean) => void }) {
  const [states, setStates] = useState<Partial<Record<DeviceName, DeviceState>>>({});
  const [pending, setPending] = useState<DeviceName | null>(null);
  const [notice, setNotice] = useState('选择设备开关，下发单设备控制指令');

  async function toggle(device: DeviceName, label: string) {
    if (pending) return;
    const next: DeviceState = states[device] === 1 ? 0 : 1;
    setPending(device);
    setNotice(`正在${next ? '开启' : '关闭'}${label}…`);
    try {
      await deviceApi.control(device, next);
      setStates(previous => ({ ...previous, [device]: next }));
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

  return <section className="surface device-control-panel" aria-labelledby="device-control-heading">
    <header className="section-heading"><div><h2 id="device-control-heading">远程设备</h2><p>通过 MQTT 向温室硬件下发控制指令</p></div><span className="device-channel"><RadioTower size={14} />farm/control/set</span></header>
    <p className="device-notice" aria-live="polite">{notice}</p>
    <div className="device-grid">{devices.map(device => {
      const state = states[device.id];
      const active = state === 1;
      const busy = pending === device.id;
      const Icon = device.icon;
      return <article className={`device-card ${active ? 'is-on' : ''}`} key={device.id} aria-label={`${device.label}控制`}>
        <span className="device-icon"><Icon size={21} /></span>
        <div className="device-copy"><strong>{device.label}</strong><small>{device.detail}</small><span>{state === undefined ? '尚未下发' : `最近下发：${active ? '开启' : '关闭'}`}</span></div>
        <button type="button" role="switch" aria-checked={active} aria-label={`${active ? '关闭' : '开启'}${device.label}`} className="device-switch" disabled={pending !== null} onClick={() => void toggle(device.id, device.label)}><span />{busy && <i />}</button>
      </article>;
    })}</div>
    <footer className="device-footer"><span>每次仅发送一个设备 · state 为数字 0/1</span><span>界面状态表示最近成功下发，不代表硬件回执</span></footer>
  </section>;
}
