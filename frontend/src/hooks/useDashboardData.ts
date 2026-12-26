import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { sensorApi } from '../api/sensor';
import { errorMessage } from '../lib/errors';
import { timestamp } from '../lib/sensors';
import { useSensorStream } from './useSensorStream';
import type { SensorData, SensorStats, RangesMap } from '../types';
import type { AlertStreamEvent } from '../types/alerts';
import type { AutomationUpdateEvent, DeviceAckEvent, DeviceCommandEvent } from '../api/devices';

export function useDashboardData(
  onReading: (data: SensorData) => void,
  onAlerts?: (event: AlertStreamEvent) => void,
  onConnect?: () => void,
  onDeviceAck?: (event: DeviceAckEvent) => void,
  onDeviceCommand?: (event: DeviceCommandEvent) => void,
  onAutomationUpdate?: (event: AutomationUpdateEvent) => void,
) {
  const [latest, setLatest] = useState<SensorData | null>(null);
  const [stats, setStats] = useState<SensorStats>({});
  const [ranges, setRanges] = useState<Partial<RangesMap>>({});
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const accept = useCallback((data: SensorData) => {
    setLatest(previous => previous && timestamp(previous.time) > timestamp(data.time) ? previous : data);
  }, []);
  const stream = useSensorStream({
    onMessage: data => { accept(data); onReading(data); },
    onAlerts,
    onDeviceAck,
    onDeviceCommand,
    onAutomationUpdate,
    onConnect,
  });
  const refresh = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    const results = await Promise.allSettled([
      sensorApi.getLatest(request.signal), sensorApi.getStats(request.signal), sensorApi.getRanges(request.signal),
    ]);
    if (request.signal.aborted) return;
    const [reading, statistics, thresholds] = results;
    if (reading.status === 'fulfilled') accept(reading.value);
    if (statistics.status === 'fulfilled') setStats(statistics.value);
    if (thresholds.status === 'fulfilled') setRanges(thresholds.value.data);
    const names = ['最新读数', '24 小时统计', '阈值配置'];
    setErrors(results.flatMap((result, index) => {
      if (result.status === 'fulfilled') return [];
      if (index === 0 && axios.isAxiosError(result.reason) && result.reason.response?.status === 404) return [];
      return [`${names[index]}：${errorMessage(result.reason)}`];
    }));
    setLoading(false);
  }, [accept]);
  useEffect(() => {
    void refresh();
    // Keep the complete snapshot fresh, including after a missed SSE event.
    const timer = setInterval(() => void refresh(), 30000);
    return () => { clearInterval(timer); controller.current?.abort(); };
  }, [refresh]);
  return { latest, stats, ranges, loading, errors, refresh, ...stream };
}
