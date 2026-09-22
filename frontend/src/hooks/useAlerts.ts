import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { alertApi } from '../api/alerts';
import { errorMessage } from '../lib/errors';
import { METRICS } from '../lib/sensors';
import type { AlertStreamEvent, AlertSummary } from '../types/alerts';

/** One shared summary for every entry point; named SSE events only invalidate snapshots. */
export function useAlerts(onOpen?: () => void) {
  const [summary, setSummary] = useState<AlertSummary | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  const openRef = useRef(onOpen);
  useEffect(() => { openRef.current = onOpen; }, [onOpen]);
  const refresh = useCallback(() => { setRevision(value => value + 1); }, []);
  const onAlerts = useCallback((event: AlertStreamEvent) => {
    for (const notification of event.notifications) {
      if (!METRICS[notification.metric] || !Number.isInteger(notification.id) || !Number.isInteger(notification.version)) continue;
      const key = `${notification.id}:${notification.version}`;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      if (seen.current.size > 500) seen.current.delete(seen.current.values().next().value!);
      toast.warning(`${METRICS[notification.metric].name}出现${notification.level === 'critical' ? '严重' : '一般'}告警`, {
        id: `alert-${key}`, action: { label: '查看告警', onClick: () => openRef.current?.() },
      });
    }
    refresh();
  }, [refresh]);
  useEffect(() => {
    const request = new AbortController(); controller.current = request;
    alertApi.summary(request.signal).then(value => {
      if (!request.signal.aborted) { setSummary(value); setError(''); }
    }).catch(reason => { if (!request.signal.aborted) setError(errorMessage(reason)); });
    return () => request.abort();
  }, [revision]);
  useEffect(() => {
    const interval = setInterval(refresh, 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(interval); controller.current?.abort(); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);
  return { summary, error, revision, refresh, onAlerts };
}
export type AlertsModel = ReturnType<typeof useAlerts>;
