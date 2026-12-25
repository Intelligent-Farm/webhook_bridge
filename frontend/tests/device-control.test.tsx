import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../src/api/client';
import { DeviceControlPanel } from '../src/components/dashboard/DeviceControlPanel';

const adapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = adapter; });

it('sends the exact single-device payload and updates only after success', async () => {
  let sent: unknown;
  apiClient.defaults.adapter = async config => {
    sent = JSON.parse(config.data);
    return { data: { code: 0, data: sent }, status: 200, statusText: 'OK', headers: {}, config };
  };
  render(<DeviceControlPanel />);

  const fan = screen.getByRole('switch', { name: '开启通风风机' });
  expect(fan.getAttribute('aria-checked')).toBe('false');
  expect(screen.getAllByText('尚未下发')).toHaveLength(5);
  await userEvent.click(fan);

  await waitFor(() => expect(sent).toEqual({ device: 'fan', state: 1 }));
  expect(screen.getByRole('switch', { name: '关闭通风风机' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText('最近下发：开启')).toBeTruthy();
});

it('shows hardware confirmation and failure states when ACK arrives', () => {
  const { rerender } = render(<DeviceControlPanel />);
  rerender(<DeviceControlPanel latestAck={{ device: 'fan', state: 1, ok: true }} />);
  expect(screen.getByText('硬件已确认：开启')).toBeTruthy();
  expect(screen.getByRole('switch', { name: '关闭通风风机' }).getAttribute('aria-checked')).toBe('true');

  rerender(<DeviceControlPanel latestAck={{ device: 'pump', state: 1, ok: false }} />);
  expect(screen.getByText('硬件执行失败')).toBeTruthy();
});
