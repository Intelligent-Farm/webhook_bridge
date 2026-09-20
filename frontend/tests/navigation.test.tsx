import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AxiosError } from 'axios';
import { apiClient } from '../src/api/client';
import App from '../src/App';
const adapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = adapter; });

it('redirects a signed-out dashboard visitor to the login form', async () => {
  window.history.replaceState({}, '', '/dashboard');
  apiClient.defaults.adapter = async config => {
    const response = { data: { code: 401, message: '未登录' }, status: 401, statusText: 'Unauthorized', headers: {}, config };
    throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, response);
  };
  render(<App />);
  expect(await screen.findByRole('textbox', { name: '用户名' })).toBeDefined();
  expect(window.location.pathname).toBe('/login');
});

it('keeps the login form usable and refreshes a consumed captcha after failure', async () => {
  window.history.replaceState({}, '', '/login');
  apiClient.defaults.adapter = async config => {
    const response = { data: { code: 400, message: '验证码错误' }, status: 400, statusText: 'Bad request', headers: {}, config };
    if (config.url === '/auth/status') response.status = 401;
    throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, undefined, response);
  };
  render(<App />);
  fireEvent.change(await screen.findByRole('textbox', { name: '用户名' }), { target: { value: 'farmer' } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret1' } });
  fireEvent.change(screen.getByRole('textbox', { name: '验证码' }), { target: { value: 'ABCD' } });
  const oldImage = screen.getByRole('img', { name: '图形验证码' }).getAttribute('src');
  fireEvent.submit(screen.getByRole('button', { name: '登录' }).closest('form')!);
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(screen.getByRole('alert').textContent).toContain('验证码错误');
  expect(screen.getByRole('img', { name: '图形验证码' }).getAttribute('src')).not.toBe(oldImage);
});
