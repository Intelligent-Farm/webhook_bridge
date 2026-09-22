import type { SensorKey, SensorRangeConfig } from './index';

export interface AlertRecord {
  id: number;
  metric: SensorKey;
  direction: 'low' | 'high';
  level: 'warning' | 'critical';
  status: 'active' | 'recovered';
  started_at: string;
  triggered_at: string;
  last_seen_at: string | null;
  last_value: number | null;
  extreme_value: number | null;
  current_value: number | null;
  current_state: 'good' | 'warning' | 'alert' | 'unknown';
  waiting_for_data: boolean;
  recovered_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  note: string | null;
  version: number;
  range: SensorRangeConfig;
}
export interface AlertDetail extends AlertRecord {
  events: { kind: 'triggered' | 'escalated' | 'recovered' | 'acknowledged'; at: string; actor: string | null; note: string | null }[];
}
export interface AlertSummary { unconfirmed: number; active_metrics: SensorKey[]; csrf_token: string }
export interface AlertRule {
  metric: SensorKey; enabled: boolean; trigger_seconds: number; recovery_seconds: number; version: number;
  updated_at: string | null; updated_by: string | null; range: SensorRangeConfig;
}
export interface AlertFilters {
  status: 'all' | 'active' | 'recovered'; metric?: SensorKey; level?: 'warning' | 'critical';
  unconfirmed?: boolean; start?: string; end?: string; page: number; page_size: number;
}
export interface AlertPage { items: AlertRecord[]; total: number; page: number; page_size: number }
export interface AlertStreamEvent { notifications: Pick<AlertRecord, 'id' | 'metric' | 'level' | 'version'>[] }
export interface AlertTrendRange { start: string; end: string }
