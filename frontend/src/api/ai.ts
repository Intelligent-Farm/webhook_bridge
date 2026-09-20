import { apiClient } from './client';
import type { SensorData } from '../types';

export interface AIAskParams {
  question?: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
}
export interface AIAskResponse {
  code: number;
  message?: string;
  data?: { response: string; sensor_data: SensorData | null };
}
export interface AIStatus {
  configured: boolean;
  model: string;
  base_url: string;
  request_timeout_seconds?: number;
}
interface AskOptions {
  signal?: AbortSignal;
  onQueued?: () => void;
  timeoutMs?: number;
}
function waitForRetry(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new DOMException('请求已取消', 'AbortError'));
    };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, 3000);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
export const aiApi = {
  ask: async (params: AIAskParams, options: AskOptions = {}): Promise<AIAskResponse> => {
    // Retry only a 202, when inference has not started. A timeout may still be running.
    for (let attempt = 0; attempt <= 20; attempt++) {
      const res = await apiClient.post<AIAskResponse>('/api/ai/ask', params, {
        signal: options.signal, timeout: options.timeoutMs ?? 150000,
      });
      if (res.data.code !== 202) return res.data;
      if (attempt === 20) throw new Error('排队等待超时，请稍后重新发送');
      options.onQueued?.();
      await waitForRetry(options.signal);
    }
    throw new Error('排队等待超时');
  },
  getStatus: async (): Promise<{ code: number; data: AIStatus }> => {
    const res = await apiClient.get<{ code: number; data: AIStatus }>('/api/ai/status');
    return res.data;
  },
};
