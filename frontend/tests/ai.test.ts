import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../src/api/client';
import { aiApi } from '../src/api/ai';

const adapter = apiClient.defaults.adapter;
afterEach(() => { apiClient.defaults.adapter = adapter; vi.useRealTimers(); });
it('retries a queued request with unchanged question and history', async () => {
  vi.useFakeTimers();
  const requests: unknown[] = [];
  apiClient.defaults.adapter = async config => {
    requests.push(JSON.parse(config.data));
    return { data: requests.length === 1 ? { code: 202, message: '排队' } : { code: 0, data: { response: '建议', sensor_data: null } }, status: 200, statusText: 'OK', headers: {}, config };
  };
  const task = aiApi.ask({ question: '土壤湿度如何？', history: [] });
  await vi.advanceTimersByTimeAsync(3000);
  expect((await task).data?.response).toBe('建议');
  expect(requests).toEqual([{ question: '土壤湿度如何？', history: [] }, { question: '土壤湿度如何？', history: [] }]);
});
it('stops a queued request when its panel is closed', async () => {
  vi.useFakeTimers();
  let calls = 0;
  apiClient.defaults.adapter = async config => {
    calls++;
    return { data: { code: 202 }, status: 202, statusText: 'Accepted', headers: {}, config };
  };
  const controller = new AbortController();
  const task = aiApi.ask({ question: 'test' }, { signal: controller.signal });
  const outcome = task.then(() => 'resolved', () => 'rejected');
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  expect(await outcome).toBe('rejected');
  await vi.advanceTimersByTimeAsync(60000);
  expect(calls).toBe(1);
});
