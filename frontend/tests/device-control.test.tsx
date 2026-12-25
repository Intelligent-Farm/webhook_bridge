import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../src/api/client';
import { DeviceControlPanel } from '../src/components/dashboard/DeviceControlPanel';

const adapter = apiClient.defaults.adapter;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  apiClient.defaults.adapter = adapter;
});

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

it('warns once after 8s if no ACK arrives, and self-recovers on a late ACK', async () => {
  vi.useFakeTimers();
  apiClient.defaults.adapter = async config => {
    const sent = JSON.parse(config.data);
    return { data: { code: 0, data: sent }, status: 200, statusText: 'OK', headers: {}, config };
  };
  const { rerender } = render(<DeviceControlPanel ackTimeoutMs={8000} />);

  await act(async () => {
    fireEvent.click(screen.getByRole('switch', { name: '开启通风风机' }));
  });
  expect(screen.getByText('最近下发：开启')).toBeTruthy();

  act(() => { vi.advanceTimersByTime(7999); });
  expect(screen.getByText('最近下发：开启')).toBeTruthy();

  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByText('未收到硬件回执')).toBeTruthy();
  expect(screen.getByText('通风风机未收到硬件回执，请检查设备状态')).toBeTruthy();

  /* 迟到的 ACK 仍可自动恢复为已确认状态 */
  rerender(<DeviceControlPanel ackTimeoutMs={8000} latestAck={{ device: 'fan', state: 1, ok: true }} />);
  expect(screen.getByText('硬件已确认：开启')).toBeTruthy();
});

it('cancels the one-shot timeout immediately once ACK arrives and never warns later', async () => {
  vi.useFakeTimers();
  apiClient.defaults.adapter = async config => {
    const sent = JSON.parse(config.data);
    return { data: { code: 0, data: sent }, status: 200, statusText: 'OK', headers: {}, config };
  };
  const { rerender } = render(<DeviceControlPanel ackTimeoutMs={8000} />);

  await act(async () => {
    fireEvent.click(screen.getByRole('switch', { name: '开启通风风机' }));
  });
  act(() => { vi.advanceTimersByTime(600); });
  rerender(<DeviceControlPanel ackTimeoutMs={8000} latestAck={{ device: 'fan', state: 1, ok: true }} />);
  expect(screen.getByText('硬件已确认：开启')).toBeTruthy();

  /* 收到 ACK 后销毁定时器，再过 60 秒也不会误报超时 */
  act(() => { vi.advanceTimersByTime(60000); });
  expect(screen.getByText('硬件已确认：开启')).toBeTruthy();
  expect(screen.queryByText('未收到硬件回执')).toBeNull();
});
