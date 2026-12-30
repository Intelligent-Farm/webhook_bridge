import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { Dashboard } from '../src/pages/Dashboard';
import { ThemeProvider } from '../src/hooks/useTheme';
import type { InternalAxiosRequestConfig } from 'axios';

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: '测试员' }, logout: async () => {} }),
}));
vi.mock('../src/hooks/useDashboardData', () => ({
  useDashboardData: () => ({
    latest: null,
    stats: {},
    ranges: {},
    loading: false,
    errors: [],
    status: 'connected',
    liveData: null,
    lastBackfill: null,
    refresh: async () => {},
  }),
}));

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = originalAdapter;
});

function mockApi(onLogsQuery?: (params: Record<string, unknown>) => void) {
  apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    if (config.url === '/api/alerts/summary') {
      return {
        data: { code: 0, data: { unconfirmed: 0, active_metrics: [], csrf_token: 'tok' } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    }
    if (config.url === '/api/devices/status') {
      return { data: { code: 0, data: {} }, status: 200, statusText: 'OK', headers: {}, config };
    }
    if (config.url === '/api/automation') {
      return {
        data: { code: 0, data: { mode: 'manual', rules: [], updated_at: null, updated_by: null } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    }
    if (config.url === '/api/logs') {
      onLogsQuery?.((config.params ?? {}) as Record<string, unknown>);
      return {
        data: {
          code: 0,
          data: {
            items: [
              {
                id: 101,
                created_at: '2026-12-30T10:20:00+08:00',
                level: 'error',
                level_label: '错误',
                category: 'device',
                category_label: '设备控制',
                source: 'actuator',
                actor: 'hardware',
                message: '硬件执行回执：fan -> 开启（执行失败）',
                details: { device: 'fan', state: 1, ok: false },
              },
              {
                id: 100,
                created_at: '2026-12-30T10:19:50+08:00',
                level: 'warn',
                level_label: '警告',
                category: 'sensor',
                category_label: '传感采集',
                source: 'sensor-node',
                actor: null,
                message: '检测到传感器通道异常（CO2(JW01)）',
                details: { health_mask: 23 },
              },
            ],
            total: 2,
            page: 1,
            page_size: 30,
            counts: { all: 42, critical: 1, error: 3, warn: 6, info: 12, debug: 20 },
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    }
    return { data: { code: 0, data: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };
}

describe('Dedicated Monitoring Logs page', () => {
  it('opens Monitoring Logs as a full main page and supports level, module, date range, and details', async () => {
    const queries: Record<string, unknown>[] = [];
    mockApi(params => queries.push(params));

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );

    const navBtn = screen.getByRole('button', { name: '监测日志', exact: true });
    fireEvent.click(navBtn);

    const heading = await screen.findByRole('heading', { name: '监测日志' });
    expect(screen.getByRole('main').contains(heading)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(navBtn.getAttribute('aria-current')).toBe('page');

    // Renders log items and expands structured JSON details
    expect(await screen.findByText(/硬件执行回执：fan -> 开启/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /查看详情/ })[0]!);
    expect(screen.getByText(/"device": "fan"/)).toBeTruthy();

    // Filter by level = error & module = device & hide debug
    const levelGroup = screen.getByRole('group', { name: '日志等级' });
    fireEvent.click(within(levelGroup).getByRole('button', { name: /错误/ }));
    fireEvent.change(screen.getByLabelText('业务模块'), { target: { value: 'device' } });
    fireEvent.click(screen.getByLabelText('隐藏高频调试明细'));

    await waitFor(() => {
      const last = queries[queries.length - 1];
      expect(last?.level).toBe('error');
      expect(last?.category).toBe('device');
      expect(last?.exclude_debug).toBe('true');
    });

    // Export link reflects active filters
    const csvLink = screen.getByRole('link', { name: /导出 CSV/ });
    const href = csvLink.getAttribute('href') ?? '';
    expect(href).toContain('level=error');
    expect(href).toContain('category=device');
    expect(href).toContain('format=csv');

    // Validates end < start date range on client side
    fireEvent.change(screen.getByLabelText('日志开始时间'), { target: { value: '2026-12-30T12:00' } });
    fireEvent.change(screen.getByLabelText('日志结束时间'), { target: { value: '2026-12-30T08:00' } });
    expect(await screen.findByText('结束时间不能早于开始时间。')).toBeTruthy();
  });
});
