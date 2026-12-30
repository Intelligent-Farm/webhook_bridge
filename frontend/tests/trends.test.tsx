import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../src/api/client';
import { AllTrends } from '../src/components/dashboard/AllTrends';

const adapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = adapter; });

it('uses realtime as the first and default interval for all trends', () => {
  apiClient.defaults.adapter = async config => ({ data: { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config });
  render(<AllTrends live={null} />);
  const allRange = screen.getByLabelText('全部趋势时间范围') as HTMLSelectElement;
  expect(allRange.value).toBe('live');
  expect(allRange.options[0]?.value).toBe('live');
});

it('loads all six metrics in pairs and reloads the shared interval', async () => {
  const requests: { params: string; unit: string }[] = [];
  apiClient.defaults.adapter = async config => {
    requests.push(config.params);
    return { data: { labels: [], full_labels: [], datasets: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };
  render(<AllTrends live={null} />);
  await waitFor(() => expect(screen.getAllByText('暂无数据')).toHaveLength(6));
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
  await userEvent.click(screen.getByRole('button', { name: '返回' }));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(6);
  expect((screen.getByLabelText('全部趋势时间范围') as HTMLSelectElement).value).toBe('day');
});
