import { apiClient } from './client';
import type { SensorData, SensorStats, RangesMap, TrendResponse, TrendInterval, SensorKey } from '../types';

export const sensorApi = {
  // 获取最新一条数据
  getLatest: async (signal?: AbortSignal): Promise<SensorData> => {
    const res = await apiClient.get<SensorData>('/api/latest', { signal });
    return res.data;
  },

  // 获取24小时统计
  getStats: async (signal?: AbortSignal): Promise<SensorStats> => {
    const res = await apiClient.get<SensorStats>('/api/stats', { signal });
    return res.data;
  },

  // 获取阈值标准 (单一数据源)
  getRanges: async (signal?: AbortSignal): Promise<{ code: number; data: RangesMap }> => {
    const res = await apiClient.get<{ code: number; data: RangesMap }>('/api/ranges', { signal });
    return res.data;
  },

  // 获取趋势数据
  getTrend: async (params: {
    unit?: TrendInterval;
    start?: string;
    end?: string;
    fields?: SensorKey[];
  }, signal?: AbortSignal): Promise<TrendResponse> => {
    const { fields = ['temp'], ...filters } = params;
    if (fields.length < 1 || fields.length > 2) throw new Error('请选择一到两项趋势指标');
    const res = await apiClient.get<TrendResponse>('/api/trend', { params: { ...filters, params: fields.join(',') }, signal });
    return res.data;
  },

  // 导出 CSV 下载链接
  getExportUrl: (params?: { start?: string; end?: string; fields?: SensorKey[] }) => {
    const searchParams = new URLSearchParams();
    if (params?.start) searchParams.append('start', params.start);
    if (params?.end) searchParams.append('end', params.end);
    if (params?.fields?.length) searchParams.append('params', params.fields.join(','));
    const qs = searchParams.toString();
    return `/api/export${qs ? `?${qs}` : ''}`;
  },
};
