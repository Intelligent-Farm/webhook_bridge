import { useState, useEffect, useRef, useCallback } from 'react';
import type { SensorData } from '../types';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';
interface UseSensorStreamOptions {
  onMessage?: (data: SensorData) => void;
  enabled?: boolean;
}

export function useSensorStream({ onMessage, enabled = true }: UseSensorStreamOptions = {}) {
  const [liveData, setLiveData] = useState<SensorData | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [lastHeartbeat, setLastHeartbeat] = useState<Date | null>(null);
  const [generation, setGeneration] = useState(0);
  const onMessageRef = useRef(onMessage);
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
    const connect = () => {
      if (disposed) return;
      close();
      setStatus('connecting');
      const current = new EventSource('/api/stream');
      source = current;
      // Also detects a connection attempt that never reaches onopen.
      armWatchdog();
      current.onopen = heartbeat;
      current.addEventListener('heartbeat', heartbeat);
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
