import { useCallback, useEffect, useState } from 'react';
const KEY = 'agropulse-sidebar';
function clamp(value: number) { return Math.max(200, Math.min(336, value)); }
export function useSidebar() {
  const [settings, setSettings] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '{}');
      return { width: Number.isFinite(value.width) ? clamp(value.width) : 232, collapsed: value.collapsed === true };
    } catch { return { width: 232, collapsed: false }; }
  });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* Use in-memory settings. */ } }, [settings]);
  const resize = useCallback((width: number) => setSettings(previous => ({ ...previous, width: clamp(width) })), []);
  const toggle = useCallback(() => setSettings(previous => ({ ...previous, collapsed: !previous.collapsed })), []);
  return { ...settings, resize, toggle };
}
