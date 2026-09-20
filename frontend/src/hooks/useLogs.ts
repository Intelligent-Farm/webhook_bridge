import { createLocalId } from '../lib/id';
import { useCallback, useEffect, useState } from 'react';
import type { LogEntry } from '../types';
export function useLogs(userKey: string) {
  const storageKey = `agropulse-logs:${userKey}`;
  const [logs, setLogs] = useState<LogEntry[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) ? saved.filter(item => typeof item?.message === 'string' && typeof item?.timestamp === 'string').slice(-200) : [];
    } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(logs)); } catch { /* Logging remains available in memory. */ } }, [logs, storageKey]);
  const addLog = useCallback((message: string, level: LogEntry['level'] = 'info') => {
    setLogs(previous => [...previous.slice(-199), { id: createLocalId(), timestamp: new Date().toISOString(), message, level }]);
  }, []);
  const clearLogs = () => setLogs([]);
  return { logs, addLog, clearLogs };
}
