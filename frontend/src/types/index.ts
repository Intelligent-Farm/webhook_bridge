export type SensorKey = 'temp' | 'air_humi' | 'soil_humi' | 'light' | 'ph' | 'co2';

export interface SensorData {
  time?: string | number | null;
  temp: number | null;
  air_humi: number | null;
  soil_humi: number | null;
  light: number | null;
  ph: number | null;
  co2: number | null;
  health_mask?: number | null;
  is_backfill?: boolean;
  received_at?: string | null;
  backfill_active?: boolean;
  backfill_data_time?: string | null;
}

export interface BackfillState {
  receivedAt: number;
  dataTime: string | number | null;
  count: number;
}

export interface MetricStat {
  avg: number;
  min: number;
  max: number;
}

export type SensorStats = Partial<Record<SensorKey, MetricStat>>;

export interface RangeBand {
  max: number | null;
  state: 'good' | 'warning' | 'alert';
  text: string;
  inclusive?: boolean;
}

export interface SensorRangeConfig {
  name: string;
  unit: string;
  bands: RangeBand[];
}

export type RangesMap = Record<SensorKey, SensorRangeConfig>;

export interface TrendResponse {
  labels: string[];
  full_labels: string[];
  datasets: Partial<Record<SensorKey, (number | null)[]>>;
}

export interface User {
  id?: number;
  username: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'stream';
  message: string;
  data?: unknown;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
  status?: 'pending' | 'done';
}

export type TrendInterval = '30m' | '1h' | '6h' | '12h' | 'hour' | 'day' | 'week' | 'month' | 'year' | 'live' | 'custom';
