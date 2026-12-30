import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { Dashboard } from '../src/pages/Dashboard';
import { ThemeProvider } from '../src/hooks/useTheme';
import type { InternalAxiosRequestConfig } from 'axios';

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: '测试员' }, logout: async () => {} }),
}));
vi.mock('../src/hooks/useDashboardData', () => ({
  useDashboardData: () => ({
    latest: {
      time: new Date().toISOString(),
      temp: 25.0,
      air_humi: 60.0,
      soil_humi: 42.0,
      light: null,
      ph: 6.8,
      co2: 420,
      health_mask: 0x1e, // BH1750 (light) faulted
    },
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

beforeEach(() => {
  window.history.replaceState(null, '', '/dashboard');
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = originalAdapter;
  window.history.replaceState(null, '', '/dashboard');
});

function setupMockApi() {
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
    if (config.url === '/api/logs') {
      return {
        data: {
          code: 0,
          data: {
            items: [],
            total: 0,
            page: 1,
            page_size: 30,
            counts: { all: 0, critical: 0, error: 0, warn: 0, info: 0, debug: 0 },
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

describe('Dashboard URL view sync and sensor export modal', () => {
  it('restores the active view from URL query on reload and handles browser history navigation', async () => {
    setupMockApi();
    window.history.replaceState(null, '', '/dashboard?view=logs');

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );

    expect(await screen.findByRole('heading', { name: '监测日志' })).toBeTruthy();
    expect(window.location.search).toBe('?view=logs');

    fireEvent.click(screen.getByRole('button', { name: '全部趋势', exact: true }));
    expect(await screen.findByRole('heading', { name: '全部环境趋势' })).toBeTruthy();
    expect(window.location.search).toBe('?view=trends');

    fireEvent.click(screen.getByRole('link', { name: '监测概览', exact: true }));
    expect(await screen.findByRole('heading', { name: /把每一刻生长/ })).toBeTruthy();
    expect(window.location.search).toBe('');

    // Simulate browser back to ?view=logs
    act(() => {
      window.history.replaceState(null, '', '/dashboard?view=logs');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('heading', { name: '监测日志' })).toBeTruthy();
  });

  it('opens the export modal, supports field & date range selection, and validates invalid inputs', async () => {
    setupMockApi();

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /导出数据/ }));
    expect(await screen.findByRole('heading', { name: '导出传感数据' })).toBeTruthy();

    // Exclude faulted light sensor via one-click healthy filter (wait for lazy modal body)
    fireEvent.click(await screen.findByRole('button', { name: '仅选正常指标' }, { timeout: 3000 }));
    fireEvent.change(screen.getByLabelText('导出开始时间'), { target: { value: '2026-12-30T08:00' } });
    fireEvent.change(screen.getByLabelText('导出结束时间'), { target: { value: '2026-12-30T12:00' } });

    const downloadLink = screen.getByRole('link', { name: /下载 CSV/ });
    const parsed = new URL(downloadLink.getAttribute('href')!, 'http://localhost');
    expect(parsed.pathname).toBe('/api/export');
    expect(parsed.searchParams.get('start')).toBe('2026-12-30 08:00:00');
    expect(parsed.searchParams.get('end')).toBe('2026-12-30 12:00:00');
    expect(parsed.searchParams.get('params')).toBe('temp,air_humi,soil_humi,ph,co2');

    // Invalid date range disables download
    fireEvent.change(screen.getByLabelText('导出结束时间'), { target: { value: '2026-12-30T07:00' } });
    expect(screen.getByText('结束时间不能早于开始时间。')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /下载 CSV/ })).toBeNull();
    expect((screen.getByRole('button', { name: /下载 CSV/ }) as HTMLButtonElement).disabled).toBe(true);

    // Clearing all metrics shows required-metric validation
    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.getByText('请至少选择 1 项要导出的传感器指标。')).toBeTruthy();
  });
});
