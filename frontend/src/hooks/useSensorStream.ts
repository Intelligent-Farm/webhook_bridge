import { useState, useEffect, useRef, useCallback } from 'react';
import type { SensorData } from '../types';
import type { AlertStreamEvent } from '../types/alerts';
import type { AutomationUpdateEvent, DeviceAckEvent, DeviceCommandEvent, DeviceName } from '../api/devices';

const DEVICE_NAMES = new Set<DeviceName>(['fan', 'pump', 'light', 'valve', 'relay']);

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';
interface UseSensorStreamOptions {
  onMessage?: (data: SensorData) => void;
  onAlerts?: (event: AlertStreamEvent) => void;
  onDeviceAck?: (event: DeviceAckEvent) => void;
  onDeviceCommand?: (event: DeviceCommandEvent) => void;
  onAutomationUpdate?: (event: AutomationUpdateEvent) => void;
  onConnect?: () => void;
  enabled?: boolean;
}

export function useSensorStream({
  onMessage,
  onAlerts,
  onDeviceAck,
  onDeviceCommand,
  onAutomationUpdate,
  onConnect,
  enabled = true,
}: UseSensorStreamOptions = {}) {
  const [liveData, setLiveData] = useState<SensorData | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [lastHeartbeat, setLastHeartbeat] = useState<Date | null>(null);
  const [generation, setGeneration] = useState(0);
  const onMessageRef = useRef(onMessage);
  const onAlertsRef = useRef(onAlerts);
  const onDeviceAckRef = useRef(onDeviceAck);
  const onDeviceCommandRef = useRef(onDeviceCommand);
  const onAutomationUpdateRef = useRef(onAutomationUpdate);
  const onConnectRef = useRef(onConnect);
  useEffect(() => {
    onAlertsRef.current = onAlerts;
    onDeviceAckRef.current = onDeviceAck;
    onDeviceCommandRef.current = onDeviceCommand;
    onAutomationUpdateRef.current = onAutomationUpdate;
    onConnectRef.current = onConnect;
  }, [onAlerts, onDeviceAck, onDeviceCommand, onAutomationUpdate, onConnect]);
  useEffect(() => { onMessageRef.current = onMessage; }, [onMessage]);
  const reconnect = useCallback(() => setGeneration(value => value + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLiveData(null);
      setLastHeartbeat(null);
      setStatus('disconnected');
      return;
    }
    let disposed = false;
    let source: EventSource | null = null;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const close = () => {
      clearTimeout(watchdog);
      if (source) {
        source.onopen = source.onmessage = source.onerror = null;
        source.removeEventListener('heartbeat', heartbeat);
        source.removeEventListener('alerts', alerts);
        source.removeEventListener('device_ack', deviceAck);
        source.removeEventListener('device_command', deviceCommand);
        source.removeEventListener('automation_update', automationUpdate);
        source.close();
        source = null;
      }
    };
    const scheduleReconnect = () => {
      close();
      if (disposed) return;
      setStatus('disconnected');
      clearTimeout(retry);
      retry = setTimeout(connect, 3000);
    };
    const armWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(scheduleReconnect, 35000);
    };
    const heartbeat = () => {
      if (disposed) return;
      setStatus('connected');
      setLastHeartbeat(new Date());
      armWatchdog();
    };
    const alerts = (event: Event) => {
      if (disposed) return;
      heartbeat();
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        if (payload && Array.isArray(payload.notifications)) onAlertsRef.current?.(payload);
      } catch { /* A malformed invalidation must never become a sensor reading. */ }
    };
    const deviceAck = (event: Event) => {
      if (disposed) return;
      heartbeat();
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        if (
          payload &&
          typeof payload === 'object' &&
          DEVICE_NAMES.has(payload.device) &&
          (payload.state === 0 || payload.state === 1) &&
          typeof payload.ok === 'boolean'
        ) {
          onDeviceAckRef.current?.(payload as DeviceAckEvent);
        }
      } catch { /* Malformed ACK events must never become sensor readings. */ }
    };
    const deviceCommand = (event: Event) => {
      if (disposed) return;
      heartbeat();
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        if (
          payload &&
          typeof payload === 'object' &&
          DEVICE_NAMES.has(payload.device) &&
          (payload.state === 0 || payload.state === 1) &&
          (payload.source === 'manual' || payload.source === 'auto')
        ) {
          onDeviceCommandRef.current?.(payload as DeviceCommandEvent);
        }
      } catch { /* Malformed command events must never become sensor readings. */ }
    };
    const automationUpdate = (event: Event) => {
      if (disposed) return;
      heartbeat();
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        if (
          payload &&
          typeof payload === 'object' &&
          (payload.mode === 'manual' || payload.mode === 'auto')
        ) {
          onAutomationUpdateRef.current?.(payload as AutomationUpdateEvent);
        }
      } catch { /* Malformed automation events must never become sensor readings. */ }
    };
    const connect = () => {
      if (disposed) return;
      close();
      setStatus('connecting');
      const current = new EventSource('/api/stream');
      source = current;
      // Also detects a connection attempt that never reaches onopen.
      armWatchdog();
      current.onopen = () => { heartbeat(); onConnectRef.current?.(); };
      current.addEventListener('heartbeat', heartbeat);
      current.addEventListener('alerts', alerts);
      current.addEventListener('device_ack', deviceAck);
      current.addEventListener('device_command', deviceCommand);
      current.addEventListener('automation_update', automationUpdate);
      current.onmessage = event => {
        if (disposed || source !== current) return;
        heartbeat();
        try {
          const data = JSON.parse(event.data) as SensorData;
          if (!data || typeof data !== 'object' || !('temp' in data)) return;
          setLiveData(data);
          onMessageRef.current?.(data);
        } catch { /* Keep the last valid reading on malformed events. */ }
      };
      current.onerror = scheduleReconnect;
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      close();
    };
  }, [enabled, generation]);
  return { liveData, status, lastHeartbeat, reconnect };
}
