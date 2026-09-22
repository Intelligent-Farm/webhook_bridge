import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { Dashboard } from '../src/pages/Dashboard';
import { ThemeProvider } from '../src/hooks/useTheme';
vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, username: '测试' }, logout: async () => {} }) }));
vi.mock('../src/hooks/useDashboardData', () => ({ useDashboardData: () => ({ latest: null, stats: {}, ranges: {}, loading: false, errors: [], status: 'connected', liveData: null, refresh: async () => {} }) }));
const adapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = adapter; });
it('opens all trends inside main with active navigation and returns to overview', async () => {
  apiClient.defaults.adapter = async config => ({ data: config.url === '/api/alerts/summary' ? { code: 0, data: { unconfirmed: 0, active_metrics: [], csrf_token: 'token' } } : { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config });
  render(<ThemeProvider><Dashboard /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: '全部趋势', exact: true }));
  const heading = await screen.findByRole('heading', { name: '全部环境趋势' });
  expect(screen.getByRole('main').contains(heading)).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('heading', { name: /把每一刻生长/ })).toBeNull();
  expect(screen.getByRole('button', { name: '全部趋势', exact: true }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(screen.getByRole('link', { name: '监测概览', exact: true }));
  expect(screen.getByRole('heading', { name: /把每一刻生长/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: '监测概览', exact: true }).getAttribute('aria-current')).toBe('page');
});

it('opens the matching enlarged trend when a sensor card is selected', async () => {
  apiClient.defaults.adapter = async config => ({ data: config.url === '/api/alerts/summary' ? { code: 0, data: { unconfirmed: 0, active_metrics: [], csrf_token: 'token' } } : { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config });
  render(<ThemeProvider><Dashboard /></ThemeProvider>);

  fireEvent.click(screen.getByRole('button', { name: '查看土壤湿度趋势' }));
  expect(await screen.findByRole('heading', { name: /土壤湿度/ }, { timeout: 3000 })).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
  expect(screen.queryByRole('heading', { name: '环境趋势' })).toBeNull();
});
