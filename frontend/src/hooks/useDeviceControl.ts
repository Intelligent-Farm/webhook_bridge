import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { deviceApi } from '../api/devices';
import type { DeviceAckEvent, DeviceName, DeviceState } from '../api/devices';
import { errorMessage } from '../lib/errors';

export const ACK_TIMEOUT_MS = 8000;

export const DEVICE_LABELS: Record<DeviceName, string> = {
  fan: '通风风机',
  pump: '灌溉水泵',
  light: '补光灯',
  valve: '电磁阀',
  relay: '扩展继电器',
};

export type DeviceAckStatus = 'pending' | 'confirmed' | 'failed' | 'timeout';

interface UseDeviceControlOptions {
  onLog?: (message: string, level: 'info' | 'warn' | 'error') => void;
  ackTimeoutMs?: number;
  autoLoad?: boolean;
  enabled?: boolean;
}

export function useDeviceControl({
  onLog,
  ackTimeoutMs = ACK_TIMEOUT_MS,
  autoLoad = true,
  enabled = true,
}: UseDeviceControlOptions = {}) {
  const [states, setStates] = useState<Partial<Record<DeviceName, DeviceState>>>({});
  const [ackStatus, setAckStatus] = useState<Partial<Record<DeviceName, DeviceAckStatus>>>({});
  const [pending, setPending] = useState<DeviceName | null>(null);
  const [notice, setNotice] = useState('选择设备开关，下发单设备控制指令');

  const timersRef = useRef<Partial<Record<DeviceName, ReturnType<typeof setTimeout>>>>({});
  const onLogRef = useRef(onLog);
  useEffect(() => {
    onLogRef.current = onLog;
  }, [onLog]);

  const clearTimer = useCallback((device: DeviceName) => {
    const existing = timersRef.current[device];
    if (existing !== undefined) {
      clearTimeout(existing);
      delete timersRef.current[device];
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const key of Object.keys(timers) as DeviceName[]) {
        const timer = timers[key];
        if (timer !== undefined) clearTimeout(timer);
        delete timers[key];
      }
    };
  }, []);

  const refresh = useCallback(() => {
    if (!enabled) return;
    void deviceApi.getStatus().then(snapshot => {
      setStates(previous => {
        const next = { ...previous };
        for (const key of Object.keys(snapshot) as DeviceName[]) {
          const ack = snapshot[key];
          if (ack && ack.ok && !timersRef.current[key]) {
            next[key] = ack.state;
          }
        }
        return next;
      });
      setAckStatus(previous => {
        const next = { ...previous };
        for (const key of Object.keys(snapshot) as DeviceName[]) {
          const ack = snapshot[key];
          if (ack && !timersRef.current[key]) {
            next[key] = ack.ok ? 'confirmed' : 'failed';
          }
        }
        return next;
      });
    }).catch(() => {});
  }, [enabled]);

  useEffect(() => {
    if (enabled && autoLoad) refresh();
  }, [enabled, autoLoad, refresh]);

  const onDeviceAck = useCallback((ack: DeviceAckEvent, silent = false) => {
    clearTimer(ack.device);
    const label = DEVICE_LABELS[ack.device];
    if (ack.ok) {
      setStates(previous => ({ ...previous, [ack.device]: ack.state }));
      setAckStatus(previous => ({ ...previous, [ack.device]: 'confirmed' }));
      const message = `${label}硬件已确认${ack.state ? '开启' : '关闭'}`;
      setNotice(message);
      if (!silent) {
        onLogRef.current?.(message, 'info');
        toast.success(message);
      }
    } else {
      setAckStatus(previous => ({ ...previous, [ack.device]: 'failed' }));
      const message = `${label}硬件执行失败`;
      setNotice(message);
      if (!silent) {
        onLogRef.current?.(message, 'error');
        toast.error(message);
      }
    }
  }, [clearTimer]);

  const toggle = useCallback(async (device: DeviceName, label: string) => {
    if (pending) return;
    const next: DeviceState = states[device] === 1 ? 0 : 1;
    setPending(device);
    setNotice(`正在${next ? '开启' : '关闭'}${label}…`);
    try {
      await deviceApi.control(device, next);
      clearTimer(device);
      setStates(previous => ({ ...previous, [device]: next }));
      setAckStatus(previous => ({ ...previous, [device]: 'pending' }));
      const message = `${label}${next ? '开启' : '关闭'}指令已发布`;
      setNotice(message);
      onLogRef.current?.(message, 'info');
      toast.success(message);

      /* 一次性超时倒计时：仅在未收到对应硬件 ACK 时触发一次提醒，收到 ACK 立即销毁 */
      timersRef.current[device] = setTimeout(() => {
        delete timersRef.current[device];
        setAckStatus(previous => (previous[device] === 'pending' ? { ...previous, [device]: 'timeout' } : previous));
        const warnMsg = `${label}未收到硬件回执，请检查设备状态`;
        setNotice(warnMsg);
        onLogRef.current?.(warnMsg, 'warn');
        toast.warning(warnMsg);
      }, ackTimeoutMs);
    } catch (error) {
      const message = `${label}指令发送失败：${errorMessage(error)}`;
      setNotice(message);
      onLogRef.current?.(message, 'error');
      toast.error(message);
    } finally {
      setPending(null);
    }
  }, [ackTimeoutMs, clearTimer, pending, states]);

  return { states, ackStatus, pending, notice, toggle, onDeviceAck, refresh };
}

export type DeviceControlModel = ReturnType<typeof useDeviceControl>;
