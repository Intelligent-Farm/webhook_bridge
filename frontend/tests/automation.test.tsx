import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '../src/api/client';
import type { AutomationConfig } from '../src/api/devices';
import { DeviceControlPanel } from '../src/components/dashboard/DeviceControlPanel';
import { useSensorStream } from '../src/hooks/useSensorStream';

const adapter = apiClient.defaults.adapter;

const SAMPLE_CONFIG: AutomationConfig = {
  mode: 'manual',
  updated_at: '2026-12-26T12:00:00',
  updated_by: 'dean3002',
  rules: [
    {
      id: 1,
      rule_key: 'soil_pump',
      name: '低湿自动灌溉',
      metric: 'soil_humi',
      device: 'pump',
      direction: 'below',
      trigger_threshold: 30,
      release_threshold: 50,
      enabled: true,
      cooldown_seconds: 15,
      last_triggered_at: null,
      last_action_state: null,
      updated_at: '2026-12-26T12:00:00',
      updated_by: null,
    },
    {
      id: 2,
      rule_key: 'temp_fan',
      name: '高温自动通风',
      metric: 'temp',
      device: 'fan',
      direction: 'above',
      trigger_threshold: 32,
      release_threshold: 28,
      enabled: true,
      cooldown_seconds: 15,
      last_triggered_at: null,
      last_action_state: null,
      updated_at: '2026-12-26T12:00:00',
      updated_by: null,
    },
  ],
};

beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiClient.defaults.adapter = adapter;
});

it('switches between manual and auto mode and locks manual switches while in auto mode', async () => {
  let modePutPayload: unknown;
  apiClient.defaults.adapter = async config => {
    if (config.url === '/api/automation/mode' && config.method === 'put') {
      modePutPayload = JSON.parse(config.data);
      const nextMode = (modePutPayload as { mode: 'manual' | 'auto' }).mode;
      return {
        data: { code: 0, message: 'ok', data: { ...SAMPLE_CONFIG, mode: nextMode } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    }
    return { data: { code: 0, data: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };

  render(<DeviceControlPanel />);
  const fanSwitch = screen.getByRole('switch', { name: '开启通风风机' });
  expect((fanSwitch as HTMLButtonElement).disabled).toBe(false);

  await userEvent.click(screen.getByRole('button', { name: '自动' }));
  await waitFor(() => expect(modePutPayload).toEqual({ mode: 'auto' }));

  expect(screen.getByText('自动联动 · 2 条规则')).toBeTruthy();
  expect((screen.getByRole('switch', { name: '开启通风风机' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/土壤湿度 <30%开/)).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: '手动' }));
  await waitFor(() => expect(modePutPayload).toEqual({ mode: 'manual' }));
  expect((screen.getByRole('switch', { name: '开启通风风机' }) as HTMLButtonElement).disabled).toBe(false);
});

it('opens automation rules modal, validates hysteresis, and saves edited thresholds', async () => {
  let savedPayload: unknown;
  apiClient.defaults.adapter = async config => {
    if (config.url === '/api/automation' && config.method === 'get') {
      return { data: { code: 0, data: SAMPLE_CONFIG }, status: 200, statusText: 'OK', headers: {}, config };
    }
    if (config.url === '/api/automation/rules' && config.method === 'put') {
      savedPayload = JSON.parse(config.data);
      const updatedRules = (savedPayload as { rules: AutomationConfig['rules'] }).rules;
      return {
        data: { code: 0, message: 'ok', data: { ...SAMPLE_CONFIG, rules: updatedRules } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    }
    return { data: { code: 0, data: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };

  render(<DeviceControlPanel />);
  await userEvent.click(screen.getByRole('button', { name: '联动规则' }));

  await waitFor(() => expect(screen.getByLabelText('低湿自动灌溉开启阈值')).toBeTruthy());

  // Set invalid hysteresis (trigger >= release for below rule) -> blocked before request
  const triggerInput = screen.getByLabelText('低湿自动灌溉开启阈值');
  await userEvent.clear(triggerInput);
  await userEvent.type(triggerInput, '55');
  await userEvent.click(screen.getByRole('button', { name: '保存规则' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(savedPayload).toBeUndefined();

  // Fix to valid hysteresis (25 < 50) -> submits PUT /api/automation/rules
  await userEvent.clear(triggerInput);
  await userEvent.type(triggerInput, '25');
  await userEvent.click(screen.getByRole('button', { name: '保存规则' }));

  await waitFor(() => expect(savedPayload).toBeTruthy());
  const rules = (savedPayload as { rules: Array<{ id: number; trigger_threshold: number }> }).rules;
  expect(rules.find(r => r.id === 1)?.trigger_threshold).toBe(25);
});

it('filters control history by source and displays auto-linkage badge and reason', async () => {
  const seenParams: Array<Record<string, unknown> | undefined> = [];
  apiClient.defaults.adapter = async config => {
    if (config.url === '/api/devices/history') {
      seenParams.push(config.params as Record<string, unknown> | undefined);
      const rows = [
        {
          id: 9,
          created_at: '2026-12-26T12:10:00',
          device: 'pump',
          event_type: 'command',
          state: 1,
          ok: null,
          actor: '低湿自动灌溉',
          source: 'auto',
          source_label: '自动联动',
          reason: '土壤湿度 26% < 30%，自动开启灌溉水泵',
        },
      ];
      return { data: { code: 0, data: rows }, status: 200, statusText: 'OK', headers: {}, config };
    }
    return { data: { code: 0, data: {} }, status: 200, statusText: 'OK', headers: {}, config };
  };

  render(<DeviceControlPanel />);
  await userEvent.click(screen.getByRole('button', { name: '控制记录' }));
  await waitFor(() => expect(screen.getByText(/自动联动开启 · 土壤湿度 26% < 30%/)).toBeTruthy());
  expect(screen.getAllByText('自动联动').length).toBeGreaterThanOrEqual(2);

  await userEvent.selectOptions(screen.getByLabelText('按来源筛选控制记录'), 'auto');
  await waitFor(() => expect(seenParams.at(-1)?.source).toBe('auto'));
});

it('routes device_command and automation_update SSE events without polluting sensor readings', () => {
  class MockStream extends EventTarget {
    static instances: MockStream[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() { super(); MockStream.instances.push(this); }
    close() {}
  }
  vi.stubGlobal('EventSource', MockStream);

  const onDeviceCommand = vi.fn();
  const onAutomationUpdate = vi.fn();
  const { result } = renderHook(() => useSensorStream({ onDeviceCommand, onAutomationUpdate }));
  const stream = MockStream.instances[0]!;

  act(() => stream.onopen?.());
  act(() => {
    stream.dispatchEvent(new MessageEvent('device_command', {
      data: JSON.stringify({ device: 'pump', state: 1, source: 'auto', reason: '土壤湿度 25% < 30%' }),
    }));
    stream.dispatchEvent(new MessageEvent('automation_update', {
      data: JSON.stringify({ mode: 'auto' }),
    }));
  });

  expect(onDeviceCommand).toHaveBeenCalledWith({
    device: 'pump',
    state: 1,
    source: 'auto',
    reason: '土壤湿度 25% < 30%',
  });
  expect(onAutomationUpdate).toHaveBeenCalledWith({ mode: 'auto' });
  expect(result.current.liveData).toBeNull();
});
