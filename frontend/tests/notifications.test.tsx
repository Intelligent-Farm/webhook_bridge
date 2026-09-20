import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { Notifications } from '../src/App';
import { ThemeProvider } from '../src/hooks/useTheme';

afterEach(() => {
  toast.dismiss();
  cleanup();
  localStorage.clear();
});

it('shows notifications expanded with the current application theme', async () => {
  localStorage.setItem('agropulse-theme', 'dark');
  render(<ThemeProvider><Notifications /></ThemeProvider>);

  toast.success('设备指令已发送');

  const message = await screen.findByText('设备指令已发送');
  const notification = message.closest('[data-sonner-toast]');
  const region = document.querySelector('[data-sonner-toaster]');

  expect(region?.classList.contains('agropulse-toaster')).toBe(true);
  expect(region?.getAttribute('data-sonner-theme')).toBe('dark');
  await waitFor(() => expect(notification?.getAttribute('data-expanded')).toBe('true'));
  expect(notification?.classList.contains('agropulse-toast')).toBe(true);
});
