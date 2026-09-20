import { apiClient } from './client';

export type DeviceName = 'fan' | 'pump' | 'light' | 'valve' | 'relay';
export type DeviceState = 0 | 1;

export const deviceApi = {
  control: async (device: DeviceName, state: DeviceState, signal?: AbortSignal) => {
    const response = await apiClient.post<{ code: number; message: string; data: { device: DeviceName; state: DeviceState } }>(
      '/api/devices/control',
      { device, state },
      { signal },
    );
    return response.data.data;
  },
};
