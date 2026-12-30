import { apiClient } from './client';
import type { LogCategory, LogFilters, LogLevel, LogPage } from '../types/logs';

function unwrap<T>(envelope: { code: number; data: T; message?: string }): T {
  if (!envelope || envelope.code !== 0 || envelope.data == null) {
    throw new Error(envelope?.message || '日志数据格式错误');
  }
  return envelope.data;
}

function buildQueryParams(filters: Partial<LogFilters>): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (filters.level && filters.level !== 'all') {
    params.level = filters.level === 'issues' ? 'critical,error' : filters.level;
  }
  if (filters.category) params.category = filters.category;
  if (filters.exclude_debug && filters.level !== 'debug') params.exclude_debug = 'true';
  if (filters.q?.trim()) params.q = filters.q.trim();
  if (filters.start) params.start = filters.start;
  if (filters.end) params.end = filters.end;
  if (filters.page) params.page = filters.page;
  if (filters.page_size) params.page_size = filters.page_size;
  return params;
}

export const logsApi = {
  async list(filters: LogFilters, signal?: AbortSignal): Promise<LogPage> {
    const response = await apiClient.get('/api/logs', {
      params: buildQueryParams(filters),
      signal,
    });
    return unwrap<LogPage>(response.data);
  },

  getExportUrl(filters: Partial<LogFilters>, format: 'csv' | 'txt' = 'csv'): string {
    const search = new URLSearchParams();
    const params = buildQueryParams({ ...filters, page: undefined, page_size: undefined });
    for (const [key, value] of Object.entries(params)) {
      search.set(key, String(value));
    }
    search.set('format', format);
    return `/api/logs/export?${search.toString()}`;
  },

  async reportClientEvent(payload: {
    level: LogLevel;
    category: LogCategory;
    message: string;
    details?: Record<string, unknown>;
  }): Promise<void> {
    await apiClient.post('/api/logs/client', payload);
  },
};
