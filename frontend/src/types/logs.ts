export type LogLevel = 'critical' | 'error' | 'warn' | 'info' | 'debug';

export type LogCategory = 'sensor' | 'device' | 'automation' | 'alert' | 'auth' | 'system';

export type LogLevelFilter = 'all' | 'issues' | LogLevel;

export interface MonitoringLogItem {
  id: number;
  created_at: string;
  level: LogLevel;
  level_label: string;
  category: LogCategory;
  category_label: string;
  source: string;
  actor: string | null;
  message: string;
  details: Record<string, unknown> | null;
}

export interface LogLevelCounts {
  all: number;
  critical: number;
  error: number;
  warn: number;
  info: number;
  debug: number;
}

export interface LogPage {
  items: MonitoringLogItem[];
  total: number;
  page: number;
  page_size: number;
  counts: LogLevelCounts;
}

export interface LogFilters {
  level: LogLevelFilter;
  category?: LogCategory;
  exclude_debug?: boolean;
  q?: string;
  start?: string;
  end?: string;
  page: number;
  page_size: number;
}
