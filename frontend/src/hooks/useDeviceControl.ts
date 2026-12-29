import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { automationApi, deviceApi } from '../api/devices';
import type {
  AutomationConfig,
  AutomationMode,
  AutomationRule,
  AutomationUpdateEvent,
  DeviceAckEvent,
  DeviceCommandEvent,
  DeviceName,
  DeviceState,
} from '../api/devices';
import { errorMessage } from '../lib/errors';

export const ACK_TIMEOUT_MS = 15000;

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
  const [mode, setModeState] = useState<AutomationMode>('manual');
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [modeBusy, setModeBusy] = useState(false);

  const timersRef = useRef<Partial<Record<DeviceName, ReturnType<typeof setTimeout>>>>({});
  const lastAckRef = useRef<Partial<Record<DeviceName, { time: number; state: DeviceState; ok: boolean }>>>({});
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

  const armAckTimer = useCallback((device: DeviceName, label: string) => {
    clearTimer(device);
    timersRef.current[device] = setTimeout(() => {
      delete timersRef.current[device];
      setAckStatus(previous => (previous[device] === 'pending' ? { ...previous, [device]: 'timeout' } : previous));
      const warnMsg = `${label}未收到硬件回执，请检查设备状态`;
      setNotice(warnMsg);
      onLogRef.current?.(warnMsg, 'warn');
      toast.warning(warnMsg);
    }, ackTimeoutMs);
  }, [ackTimeoutMs, clearTimer]);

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

  const applyAutomationConfig = useCallback((config: AutomationConfig | undefined) => {
    if (!config) return;
    if (config.mode === 'manual' || config.mode === 'auto') {
      setModeState(config.mode);
    }
    if (Array.isArray(config.rules)) {
      setRules(config.rules);
    }
  }, []);

  const refreshAutomation = useCallback(() => {
    if (!enabled) return;
    void automationApi.getConfig().then(applyAutomationConfig).catch(() => {});
  }, [applyAutomationConfig, enabled]);

  const refresh = useCallback(() => {
    if (!enabled) return;
    const startedAt = Date.now();
    void deviceApi.getStatus().then(snapshot => {
      setStates(previous => {
        const next = { ...previous };
        for (const key of Object.keys(snapshot) as DeviceName[]) {
          const ack = snapshot[key];
          const newerLiveAck = (lastAckRef.current[key]?.time ?? 0) >= startedAt;
          if (ack && ack.ok && !timersRef.current[key] && !newerLiveAck) {
            next[key] = ack.state;
          }
        }
        return next;
      });
      setAckStatus(previous => {
        const next = { ...previous };
        for (const key of Object.keys(snapshot) as DeviceName[]) {
          const ack = snapshot[key];
          const newerLiveAck = (lastAckRef.current[key]?.time ?? 0) >= startedAt;
          if (ack && !timersRef.current[key] && !newerLiveAck) {
            next[key] = ack.ok ? 'confirmed' : 'failed';
          }
        }
        return next;
      });
    }).catch(() => {});
    refreshAutomation();
  }, [enabled, refreshAutomation]);

  useEffect(() => {
    if (enabled && autoLoad) refresh();
  }, [enabled, autoLoad, refresh]);

  const onDeviceAck = useCallback((ack: DeviceAckEvent, silent = false) => {
    clearTimer(ack.device);
    lastAckRef.current[ack.device] = { time: Date.now(), state: ack.state, ok: ack.ok };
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

  const onDeviceCommand = useCallback((event: DeviceCommandEvent) => {
    const label = DEVICE_LABELS[event.device];
    const recentAck = lastAckRef.current[event.device];
    const alreadyAcked = !!recentAck
      && recentAck.state === event.state
      && (Date.now() - recentAck.time) < 2000;

    if (!alreadyAcked) {
      setStates(previous => ({ ...previous, [event.device]: event.state }));
      setAckStatus(previous => ({ ...previous, [event.device]: 'pending' }));
      armAckTimer(event.device, label);
    }

    if (event.source === 'auto') {
      const message = event.reason
        ? `自动联动：${event.reason}`
        : `自动联动：已下发${label}${event.state ? '开启' : '关闭'}指令`;
      setNotice(message);
      onLogRef.current?.(message, 'info');
      toast.info(message);
    }
  }, [armAckTimer]);

  const onAutomationUpdate = useCallback((event: AutomationUpdateEvent) => {
    setModeState(event.mode);
    refreshAutomation();
  }, [refreshAutomation]);

  const setMode = useCallback(async (nextMode: AutomationMode) => {
    if (modeBusy || nextMode === mode) return;
    setModeBusy(true);
    try {
      const updated = await automationApi.setMode(nextMode);
      applyAutomationConfig(updated);
      const message = nextMode === 'auto'
        ? '已切换为自动模式，设备将按阈值规则自动联动控制'
        : '已切换为手动模式，可人工点击开关控制设备';
      setNotice(message);
      onLogRef.current?.(message, 'info');
      toast.success(message);
    } catch (error) {
      const message = `切换控制模式失败：${errorMessage(error)}`;
      setNotice(message);
      onLogRef.current?.(message, 'error');
      toast.error(message);
    } finally {
      setModeBusy(false);
    }
  }, [applyAutomationConfig, mode, modeBusy]);

  const toggle = useCallback(async (device: DeviceName, label: string) => {
    if (pending || mode === 'auto') return;
    const next: DeviceState = states[device] === 1 ? 0 : 1;
    const startedAt = Date.now();
    setPending(device);
    setNotice(`正在${next ? '开启' : '关闭'}${label}…`);
    try {
      await deviceApi.control(device, next);
      const recentAck = lastAckRef.current[device];
      const ackArrivedDuringRequest = !!recentAck && recentAck.time >= startedAt;
      if (!ackArrivedDuringRequest) {
        setStates(previous => ({ ...previous, [device]: next }));
        setAckStatus(previous => ({ ...previous, [device]: 'pending' }));
        const message = `${label}${next ? '开启' : '关闭'}指令已发布`;
        setNotice(message);
        onLogRef.current?.(message, 'info');
        toast.success(message);

        /* 一次性超时倒计时：仅在未收到对应硬件 ACK 时触发一次提醒，收到 ACK 立即销毁 */
        armAckTimer(device, label);
      }
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 409) {
        refreshAutomation();
      }
      const message = `${label}指令发送失败：${errorMessage(error)}`;
      setNotice(message);
      onLogRef.current?.(message, 'error');
      toast.error(message);
    } finally {
      setPending(null);
    }
  }, [armAckTimer, mode, pending, refreshAutomation, states]);

  return {
    states,
    ackStatus,
    pending,
    notice,
    mode,
    rules,
    modeBusy,
    toggle,
    setMode,
    applyAutomationConfig,
    onDeviceAck,
    onDeviceCommand,
    onAutomationUpdate,
    refresh,
    refreshAutomation,
  };
}

export type DeviceControlModel = ReturnType<typeof useDeviceControl>;
