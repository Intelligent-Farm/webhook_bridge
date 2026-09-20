import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../src/api/client';
import { TrendPanel } from '../src/components/dashboard/TrendPanel';
import { AllTrends } from '../src/components/dashboard/AllTrends';

const adapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = adapter; });
it('uses realtime as the first and default interval for both trend views', () => {
  apiClient.defaults.adapter = async config => ({ data: { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config });

  const main = render(<TrendPanel fields={['temp']} onFields={() => {}} live={null} />);
  const mainRange = screen.getByLabelText('趋势时间范围') as HTMLSelectElement;
  expect(mainRange.value).toBe('live');
  expect(mainRange.options[0]?.value).toBe('live');
  main.unmount();

  render(<AllTrends live={null} />);
  const allRange = screen.getByLabelText('全部趋势时间范围') as HTMLSelectElement;
  expect(allRange.value).toBe('live');
  expect(allRange.options[0]?.value).toBe('live');
});

it('leaves pending history loading when switching to unapplied custom dates', async () => {
  apiClient.defaults.adapter = () => new Promise(() => {});
  render(<TrendPanel fields={['temp']} onFields={() => {}} live={null} />);
  expect(screen.getByRole('status').textContent).toContain('正在读取');
  await userEvent.selectOptions(screen.getByLabelText('趋势时间范围'), 'custom');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('选择时间后点击查询')).toBeTruthy();
  expect(screen.getByRole('link', { name: '导出所选数据' }).getAttribute('aria-disabled')).toBe('true');
});
it('loads all six metrics in pairs and reloads the shared interval', async () => {
  const requests: { params: string; unit: string }[] = [];
  apiClient.defaults.adapter = async config => {
    requests.push(config.params);
    return { data: { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };
  render(<AllTrends live={null} />);
  await waitFor(() => expect(screen.getAllByText('暂无可展示的数据')).toHaveLength(6));
  expect(requests.map(item => item.params)).toEqual(['temp,air_humi', 'soil_humi,light', 'ph,co2']);
  expect(requests.every(item => item.unit === 'live')).toBe(true);
  await userEvent.selectOptions(screen.getByLabelText('全部趋势时间范围'), 'day');
  await waitFor(() => expect(requests).toHaveLength(6));
  await userEvent.selectOptions(screen.getByLabelText('全部趋势时间范围'), 'live');
  await waitFor(() => expect(requests).toHaveLength(9));
  expect(requests.slice(6).every(item => item.unit === 'live')).toBe(true);
});

it('expands a trend card in place and restores the grid without losing the time range', async () => {
  apiClient.defaults.adapter = async config => ({ data: { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config });
  render(<AllTrends live={null} />);
  await userEvent.selectOptions(screen.getByLabelText('全部趋势时间范围'), 'day');
  await userEvent.click(screen.getByRole('button', { name: '放大土壤湿度趋势' }));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
  expect(screen.getByRole('heading', { name: /土壤湿度/ })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '返回全部趋势' }));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(6);
  expect((screen.getByLabelText('全部趋势时间范围') as HTMLSelectElement).value).toBe('day');
});
