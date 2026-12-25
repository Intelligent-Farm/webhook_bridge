import { apiClient } from './client';

export type DeviceName = 'fan' | 'pump' | 'light' | 'valve' | 'relay';
export type DeviceState = 0 | 1;

export interface DeviceAckEvent {
  device: DeviceName;
  state: DeviceState;
  ok: boolean;
  received_at?: string;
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
};
