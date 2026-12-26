import { apiClient } from './client';
import type { SensorKey } from '../types';

export type DeviceName = 'fan' | 'pump' | 'light' | 'valve' | 'relay';
export type DeviceState = 0 | 1;
export type ControlSource = 'manual' | 'auto' | 'hardware';
export type AutomationMode = 'manual' | 'auto';
export type AutomationDirection = 'below' | 'above';

export interface DeviceAckEvent {
  device: DeviceName;
  state: DeviceState;
  ok: boolean;
  received_at?: string;
}

export interface DeviceCommandEvent {
  device: DeviceName;
  state: DeviceState;
  source: 'manual' | 'auto';
  source_label?: string;
  actor?: string | null;
  reason?: string | null;
  created_at?: string;
}

export interface DeviceControlLogItem {
  id: number;
  created_at: string | null;
  device: DeviceName;
  event_type: 'command' | 'ack';
  state: DeviceState;
  ok: boolean | null;
  actor: string | null;
  source?: ControlSource;
  source_label?: string;
  reason?: string | null;
}

export interface AutomationRule {
  id: number;
  rule_key?: string;
  name: string;
  metric: SensorKey;
  device: DeviceName;
  direction: AutomationDirection;
  trigger_threshold: number;
  release_threshold: number;
  enabled: boolean;
  cooldown_seconds: number;
  last_triggered_at: string | null;
  last_action_state: DeviceState | null;
  updated_at: string | null;
  updated_by: string | null;
}

export interface AutomationConfig {
  mode: AutomationMode;
  updated_at: string | null;
  updated_by: string | null;
  rules: AutomationRule[];
}

export interface AutomationUpdateEvent {
  mode: AutomationMode;
  updated_at?: string | null;
  updated_by?: string | null;
}

export interface AutomationRuleDraft {
  name: string;
  metric: SensorKey;
  device: DeviceName;
  direction: AutomationDirection;
  trigger_threshold: number;
  release_threshold: number;
  enabled: boolean;
  cooldown_seconds: number;
}

export const deviceApi = {
  control: async (device: DeviceName, state: DeviceState, signal?: AbortSignal) => {
    const response = await apiClient.post<{ code: number; message: string; data: { device: DeviceName; state: DeviceState } }>(
      '/api/devices/control',
      { device, state },
      { signal },
    );
    return response.data.data;
  },
  getStatus: async (signal?: AbortSignal) => {
    const response = await apiClient.get<{ code: number; data: Partial<Record<DeviceName, DeviceAckEvent>> }>(
      '/api/devices/status',
      { signal },
    );
    return response.data.data ?? {};
  },
  getHistory: async (params?: { device?: DeviceName; source?: ControlSource; limit?: number }, signal?: AbortSignal) => {
    const response = await apiClient.get<{ code: number; data: DeviceControlLogItem[] }>(
      '/api/devices/history',
      { params, signal },
    );
    return response.data.data ?? [];
  },
};

export const automationApi = {
  getConfig: async (signal?: AbortSignal) => {
    const response = await apiClient.get<{ code: number; data: AutomationConfig }>(
      '/api/automation',
      { signal },
    );
    return response.data.data;
  },
  setMode: async (mode: AutomationMode, signal?: AbortSignal) => {
    const response = await apiClient.put<{ code: number; message: string; data: AutomationConfig }>(
      '/api/automation/mode',
      { mode },
      { signal },
    );
    return response.data.data;
  },
  saveRules: async (rules: AutomationRule[], signal?: AbortSignal) => {
    const response = await apiClient.put<{ code: number; message: string; data: AutomationConfig }>(
      '/api/automation/rules',
      {
        rules: rules.map(rule => ({
          id: rule.id,
          name: rule.name,
          metric: rule.metric,
          device: rule.device,
          direction: rule.direction,
          trigger_threshold: rule.trigger_threshold,
          release_threshold: rule.release_threshold,
          enabled: rule.enabled,
          cooldown_seconds: rule.cooldown_seconds,
        })),
      },
      { signal },
    );
    return response.data.data;
  },
  createRule: async (rule: AutomationRuleDraft, signal?: AbortSignal) => {
    const response = await apiClient.post<{ code: number; message: string; data: AutomationRule; config: AutomationConfig }>(
      '/api/automation/rules',
      rule,
      { signal },
    );
    return response.data;
  },
  deleteRule: async (ruleId: number, signal?: AbortSignal) => {
    const response = await apiClient.delete<{ code: number; message: string; data: AutomationConfig }>(
      `/api/automation/rules/${ruleId}`,
      { signal },
    );
    return response.data.data;
  },
};
