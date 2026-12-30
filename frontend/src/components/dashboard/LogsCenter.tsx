import { useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  OctagonAlert,
  Radio,
  RefreshCw,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { logsApi } from '../../api/logs';
import { errorMessage } from '../../lib/errors';
import { localDateTime } from '../../lib/sensors';
import type {
  LogCategory,
  LogFilters,
  LogLevel,
  LogLevelFilter,
  LogPage,
} from '../../types/logs';

const LEVEL_META: Record<LogLevel, { label: string; short: string }> = {
  critical: { label: '严重', short: 'CRIT' },
  error: { label: '错误', short: 'ERR' },
  warn: { label: '警告', short: 'WARN' },
  info: { label: '信息', short: 'INFO' },
  debug: { label: '调试', short: 'DEBUG' },
};

const LEVEL_TABS: Array<{ key: LogLevelFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'critical', label: '严重' },
  { key: 'error', label: '错误' },
  { key: 'warn', label: '警告' },
  { key: 'info', label: '信息' },
  { key: 'debug', label: '调试' },
];

const CATEGORY_OPTIONS: Array<{ value: '' | LogCategory; label: string }> = [
  { value: '', label: '全部模块' },
  { value: 'sensor', label: '传感采集' },
  { value: 'device', label: '设备控制' },
  { value: 'automation', label: '自动联动' },
  { value: 'alert', label: '环境告警' },
  { value: 'auth', label: '账户安全' },
  { value: 'system', label: '系统运行' },
];

type TimePresetKey = '1h' | '6h' | '24h' | '7d' | 'all' | 'custom';

const TIME_PRESETS: Array<{ key: Exclude<TimePresetKey, 'custom'>; label: string; hours?: number }> = [
  { key: '1h', label: '近 1 小时', hours: 1 },
  { key: '6h', label: '近 6 小时', hours: 6 },
  { key: '24h', label: '近 24 小时', hours: 24 },
  { key: '7d', label: '近 7 天', hours: 24 * 7 },
  { key: 'all', label: '全部时间' },
];

function formatLogTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function toLocalInputMinute(date: Date): string {
  return localDateTime(date).slice(0, 16);
}

export function LogsCenter({ liveTick = 0 }: { liveTick?: number }) {
  const [filters, setFilters] = useState<LogFilters>({
    level: 'all',
    exclude_debug: false,
    page: 1,
    page_size: 30,
  });
  const [dates, setDates] = useState({ start: '', end: '' });
  const [preset, setPreset] = useState<TimePresetKey>('all');
  const [searchInput, setSearchInput] = useState('');
  const [liveFollow, setLiveFollow] = useState(true);
  const [manualRefresh, setManualRefresh] = useState(0);
  const [page, setPage] = useState<LogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const dateError = !!dates.start && !!dates.end && new Date(dates.start) > new Date(dates.end);

  function update(patch: Partial<LogFilters>) {
    setFilters(previous => ({ ...previous, ...patch, page: 1 }));
  }

  // 防抖同步搜索关键词
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim() || undefined;
      setFilters(previous => (previous.q === trimmed ? previous : { ...previous, q: trimmed, page: 1 }));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // 仅当开启实时追踪、处于第 1 页且未限定历史结束时间时响应实时刷新脉冲
  const effectiveLiveTick = liveFollow && filters.page === 1 && !dates.end ? liveTick : 0;

  useEffect(() => {
    const controller = new AbortController();
    if (dateError) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    logsApi
      .list(filters, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(data.total / filters.page_size));
        if (filters.page > lastPage) {
          setFilters(previous => ({ ...previous, page: lastPage }));
          return;
        }
        setPage(data);
        setError('');
        setLoading(false);
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setError(errorMessage(reason));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [filters, manualRefresh, effectiveLiveTick, dateError]);

  function applyPreset(key: Exclude<TimePresetKey, 'custom'>) {
    setPreset(key);
    if (key === 'all') {
      setDates({ start: '', end: '' });
      update({ start: undefined, end: undefined });
      return;
    }
    const presetConfig = TIME_PRESETS.find(item => item.key === key);
    if (!presetConfig?.hours) return;
    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - presetConfig.hours * 3600 * 1000);
    const startInput = toLocalInputMinute(startDate);
    setDates({ start: startInput, end: '' });
    update({ start: new Date(startInput).toISOString(), end: undefined });
  }

  function resetFilters() {
    setPreset('all');
    setDates({ start: '', end: '' });
    setSearchInput('');
    setExpandedIds({});
    setFilters({ level: 'all', exclude_debug: false, page: 1, page_size: 30 });
  }

  function toggleDetails(id: number) {
    setExpandedIds(previous => ({ ...previous, [id]: !previous[id] }));
  }

  const counts = page?.counts;
  const issueCount = (counts?.critical ?? 0) + (counts?.error ?? 0);
  const totalPages = Math.max(1, Math.ceil((page?.total ?? 0) / filters.page_size));

  return (
    <>
      <header className="page-heading">
        <div>
          <div className="eyebrow">MONITORING LOGS</div>
          <h1>监测日志</h1>
          <p>按日期时间范围、日志等级与业务模块检索全链路运行日志。</p>
        </div>
        <div className="toolbar page-actions">
          <button
            className={`button${liveFollow ? ' is-live-active' : ''}`}
            aria-pressed={liveFollow}
            onClick={() => setLiveFollow(prev => !prev)}
            title="开启后在第 1 页自动追踪最新上报与系统事件"
          >
            <Radio size={15} />
            {liveFollow ? '实时追踪中' : '实时追踪已暂停'}
          </button>
          <a className="button" href={logsApi.getExportUrl(filters, 'csv')}>
            <Download size={15} />
            导出 CSV
          </a>
          <a className="button" href={logsApi.getExportUrl(filters, 'txt')}>
            <FileText size={15} />
            导出 TXT
          </a>
          <button className="button primary" disabled={loading} onClick={() => setManualRefresh(n => n + 1)}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            刷新日志
          </button>
        </div>
      </header>

      <section className="logs-summary-grid" aria-label="日志等级统计摘要">
        <button
          type="button"
          className={`surface logs-stat-card${filters.level === 'all' ? ' is-selected' : ''}`}
          onClick={() => update({ level: 'all' })}
        >
          <span className="summary-icon">
            <FileText size={20} />
          </span>
          <div>
            <small>当前范围总量</small>
            <strong>{counts ? counts.all.toLocaleString('zh-CN') : '—'}</strong>
            <span>覆盖全链路持久化日志</span>
          </div>
        </button>

        <button
          type="button"
          className={`surface logs-stat-card${filters.level === 'issues' ? ' is-selected' : ''}`}
          onClick={() => update({ level: 'issues' })}
        >
          <span className={`summary-icon${issueCount > 0 ? ' danger' : ''}`}>
            <OctagonAlert size={20} />
          </span>
          <div>
            <small>严重 / 错误</small>
            <strong className={issueCount > 0 ? 'danger-text' : ''}>{counts ? issueCount.toLocaleString('zh-CN') : '—'}</strong>
            <span>严重 {counts?.critical ?? 0} · 错误 {counts?.error ?? 0}</span>
          </div>
        </button>

        <button
          type="button"
          className={`surface logs-stat-card${filters.level === 'warn' ? ' is-selected' : ''}`}
          onClick={() => update({ level: 'warn' })}
        >
          <span className="summary-icon amber">
            <TriangleAlert size={20} />
          </span>
          <div>
            <small>警告事件</small>
            <strong className={(counts?.warn ?? 0) > 0 ? 'amber-text' : ''}>
              {counts ? counts.warn.toLocaleString('zh-CN') : '—'}
            </strong>
            <span>传感器异常、离线与一般告警</span>
          </div>
        </button>

        <button
          type="button"
          className={`surface logs-stat-card${filters.level === 'info' ? ' is-selected' : ''}`}
          onClick={() => update({ level: 'info' })}
        >
          <span className="summary-icon">
            <Activity size={20} />
          </span>
          <div>
            <small>信息 / 调试</small>
            <strong>{counts ? (counts.info + counts.debug).toLocaleString('zh-CN') : '—'}</strong>
            <span>信息 {counts?.info ?? 0} · 调试 {counts?.debug ?? 0}</span>
          </div>
        </button>
      </section>

      <section className="surface alert-list-panel logs-center-panel" aria-label="监测日志列表">
        <div className="alert-filter-top">
          <div className="alert-tabs logs-level-tabs" role="group" aria-label="日志等级">
            {LEVEL_TABS.map(tab => {
              const countValue = counts ? counts[tab.key as keyof typeof counts] : undefined;
              return (
                <button
                  key={tab.key}
                  className={filters.level === tab.key ? 'selected' : ''}
                  aria-pressed={filters.level === tab.key}
                  onClick={() => update({ level: tab.key })}
                >
                  {tab.key !== 'all' && <span className={`log-dot level-${tab.key}`} aria-hidden="true" />}
                  {tab.label}
                  {countValue !== undefined && <span className="log-tab-count">{countValue}</span>}
                </button>
              );
            })}
          </div>
          <label className="alert-checkbox">
            <input
              type="checkbox"
              checked={!!filters.exclude_debug}
              disabled={filters.level === 'debug'}
              onChange={event => update({ exclude_debug: event.target.checked })}
            />
            隐藏高频调试明细
          </label>
        </div>

        <div className="logs-preset-row">
          <div className="logs-presets" role="group" aria-label="快捷时间范围">
            {TIME_PRESETS.map(item => (
              <button
                key={item.key}
                type="button"
                className={`logs-preset-chip${preset === item.key ? ' is-active' : ''}`}
                aria-pressed={preset === item.key}
                onClick={() => applyPreset(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {filters.level === 'issues' && (
            <span className="muted small-text">当前筛选：严重 + 错误</span>
          )}
        </div>

        <div className="alert-filters logs-filters">
          <label>
            业务模块
            <select
              aria-label="业务模块"
              value={filters.category ?? ''}
              onChange={event => update({ category: (event.target.value as LogCategory) || undefined })}
            >
              {CATEGORY_OPTIONS.map(opt => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            关键词搜索
            <div className="logs-search-box">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                aria-label="日志关键词搜索"
                placeholder="搜索内容、设备、来源或操作人"
                value={searchInput}
                onChange={event => setSearchInput(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    update({ q: searchInput.trim() || undefined });
                  }
                }}
              />
            </div>
          </label>

          {(['start', 'end'] as const).map(key => (
            <label key={key}>
              {key === 'start' ? '开始时间' : '结束时间'}
              <input
                type="datetime-local"
                value={dates[key]}
                aria-label={key === 'start' ? '日志开始时间' : '日志结束时间'}
                onChange={event => {
                  const value = event.target.value;
                  setPreset('custom');
                  setDates(previous => ({ ...previous, [key]: value }));
                  update({ [key]: value ? new Date(value).toISOString() : undefined });
                }}
              />
            </label>
          ))}
        </div>

        <div className="logs-filter-bar-footer">
          <label className="logs-page-size">
            每页条数
            <select
              aria-label="每页条数"
              value={filters.page_size}
              onChange={event => update({ page_size: Number(event.target.value) })}
            >
              <option value={20}>20 条</option>
              <option value={30}>30 条</option>
              <option value={50}>50 条</option>
              <option value={100}>100 条</option>
            </select>
          </label>
          <button type="button" className="text-button" onClick={resetFilters}>
            重置筛选
          </button>
        </div>

        {dateError && (
          <p role="alert" className="error-box">
            结束时间不能早于开始时间。
          </p>
        )}
        {error && (
          <p role="alert" className="error-box">
            {error}
            <button className="text-button" onClick={() => setManualRefresh(n => n + 1)}>
              重试
            </button>
          </p>
        )}

        <div aria-busy={loading}>
          {!page && loading ? (
            <p className="empty-state">正在加载监测日志…</p>
          ) : (
            page &&
            !error &&
            !dateError && (
              <>
                {!page.items.length ? (
                  <div className="empty-state">
                    <FileText size={26} />
                    <p>当前筛选条件下暂无监测日志</p>
                  </div>
                ) : (
                  <div className="logs-records" role="list">
                    {page.items.map(item => {
                      const hasDetails = item.details && Object.keys(item.details).length > 0;
                      const expanded = !!expandedIds[item.id];
                      const meta = LEVEL_META[item.level] ?? { label: item.level_label, short: item.level.toUpperCase() };
                      return (
                        <article
                          key={item.id}
                          role="listitem"
                          className={`log-record-row level-${item.level}`}
                        >
                          <div className="log-record-top">
                            <time dateTime={item.created_at}>{formatLogTimestamp(item.created_at)}</time>
                            <span className={`log-badge level-${item.level}`} title={meta.short}>
                              {meta.label}
                            </span>
                            <span className="log-category-chip">{item.category_label}</span>
                            <span className="log-source-meta">
                              {item.actor ? `${item.actor} · ${item.source}` : item.source}
                            </span>
                            {hasDetails && (
                              <button
                                type="button"
                                className="text-button log-detail-toggle"
                                aria-expanded={expanded}
                                onClick={() => toggleDetails(item.id)}
                              >
                                {expanded ? (
                                  <>
                                    收起详情 <ChevronUp size={13} />
                                  </>
                                ) : (
                                  <>
                                    查看详情 <ChevronDown size={13} />
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                          <p className="log-record-message">{item.message}</p>
                          {hasDetails && expanded && (
                            <pre className="log-record-details">
                              {JSON.stringify(item.details, null, 2)}
                            </pre>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                <div className="alert-pagination">
                  <span className="muted" aria-live="polite">
                    共 {page.total.toLocaleString('zh-CN')} 条 · 第 {page.page} / {totalPages} 页
                  </span>
                  <div className="toolbar">
                    <button
                      className="button"
                      disabled={loading || filters.page <= 1}
                      onClick={() => setFilters(previous => ({ ...previous, page: previous.page - 1 }))}
                    >
                      上一页
                    </button>
                    <button
                      className="button"
                      disabled={loading || filters.page * filters.page_size >= page.total}
                      onClick={() => setFilters(previous => ({ ...previous, page: previous.page + 1 }))}
                    >
                      下一页
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      </section>
    </>
  );
}
