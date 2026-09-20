import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { authApi } from '../src/api/auth';
import { sensorApi } from '../src/api/sensor';
import { deviceApi } from '../src/api/devices';
import { AuthProvider, useAuth } from '../src/hooks/useAuth';
import type { InternalAxiosRequestConfig } from 'axios';

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = originalAdapter; });
function respond(body: unknown, inspect?: (config: InternalAxiosRequestConfig) => void) {
  apiClient.defaults.adapter = async config => {
    inspect?.(config);
    return { data: body, status: 200, statusText: 'OK', headers: {}, config };
  };
}

describe('Flask API contracts', () => {
  it('restores an authenticated session from the Flask status envelope', async () => {
    respond({ code: 0, data: { user_id: 7, username: '农场管理员' } });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toEqual({ id: 7, username: '农场管理员' });
  });
  it('sends confirmation when changing a password', async () => {
    let payload: unknown;
    respond({ code: 0, message: 'success' }, config => { payload = JSON.parse(config.data); });
    await authApi.changePassword('old-pass', 'new-pass', 'new-pass');
    expect(payload).toEqual({ old_password: 'old-pass', new_password: 'new-pass', confirm_password: 'new-pass' });
  });
  it('queries the selected metrics using the backend params key', async () => {
    let query: unknown;
    respond({ labels: [], full_labels: [], datasets: { co2: [], ph: [] } }, config => { query = config.params; });
    await sensorApi.getTrend({ unit: 'live', fields: ['co2', 'ph'] });
    expect(query).toEqual({ unit: 'live', params: 'co2,ph' });
  });
  it('exports the selected metrics without silently falling back to temperature', () => {
    const url = sensorApi.getExportUrl({ fields: ['co2', 'soil_humi'] });
    expect(new URL(url, 'http://localhost').searchParams.get('params')).toBe('co2,soil_humi');
  });
  it('posts the hardware command without extra fields', async () => {
    let payload: unknown;
    respond({ code: 0, data: { device: 'valve', state: 1 } }, config => { payload = JSON.parse(config.data); });
    await deviceApi.control('valve', 1);
    expect(payload).toEqual({ device: 'valve', state: 1 });
  });
});

it('reports a failed post-login session check instead of silently staying on the form', async () => {
  apiClient.defaults.adapter = async config => {
    if (config.url === '/auth/status') throw new Error('connection lost');
    return { data: { code: 0, message: 'success' }, status: 200, statusText: 'OK', headers: {}, config };
  };
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    await expect(result.current.login({ username: 'farmer', password: 'secret1', captcha: 'ABCD' })).rejects.toThrow();
  });
});
