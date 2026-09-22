import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { apiClient } from '../src/api/client';
import { Dashboard } from '../src/pages/Dashboard';
import { ThemeProvider } from '../src/hooks/useTheme';

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: '测试' }, logout: async () => {} }),
}));
vi.mock('../src/hooks/useDashboardData', () => ({
  useDashboardData: () => ({
    latest: null,
    stats: {},
    ranges: {},
    loading: false,
    errors: [],
    status: 'connected',
    liveData: null,
    refresh: async () => {},
  }),
}));

const adapter = apiClient.defaults.adapter;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.removeItem('agropulse-assistant-capsule');
  apiClient.defaults.adapter = adapter;
});

function renderDashboard() {
  apiClient.defaults.adapter = async config => ({
    data: { code: 0, data: config.url === '/api/alerts/summary' ? { unconfirmed: 0, active_metrics: [], csrf_token: 'token' } : { configured: false, model: '', base_url: '' } },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  });
  return render(<ThemeProvider><Dashboard /></ThemeProvider>);
}

it('keeps observations in a fixed scrollable rail and opens AI from a capsule', async () => {
  renderDashboard();

  const observations = screen.getByRole('region', { name: '环境观察消息' });
  expect(observations.classList.contains('attention-panel-scroll')).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: '打开 AI 农事助手' }));
  expect(await screen.findByRole('dialog', { name: 'AI 农事助手' })).toBeTruthy();
});

it('snaps the assistant capsule to the nearest side and stores its placement', () => {
  renderDashboard();
  const capsule = screen.getByRole('button', { name: '打开 AI 农事助手' });
  expect(capsule.getAttribute('data-side')).toBe('right');

  fireEvent.pointerDown(capsule, { clientX: 1050, clientY: 600, pointerId: 1 });
  fireEvent.pointerMove(capsule, { clientX: 120, clientY: 300, pointerId: 1 });
  fireEvent.pointerUp(capsule, { clientX: 120, clientY: 300, pointerId: 1 });

  expect(capsule.getAttribute('data-side')).toBe('left');
  expect(JSON.parse(localStorage.getItem('agropulse-assistant-capsule') ?? '{}')).toMatchObject({ side: 'left' });
});

it('reveals the edge capsule on hover or focus and retracts it after a short delay', () => {
  vi.useFakeTimers();
  renderDashboard();
  const capsule = screen.getByRole('button', { name: '打开 AI 农事助手' });

  expect(capsule.getAttribute('data-revealed')).toBe('false');

  fireEvent.mouseEnter(capsule);
  expect(capsule.getAttribute('data-revealed')).toBe('true');
  fireEvent.mouseLeave(capsule);
  expect(capsule.getAttribute('data-revealed')).toBe('true');
  act(() => vi.advanceTimersByTime(300));
  expect(capsule.getAttribute('data-revealed')).toBe('false');

  fireEvent.focus(capsule);
  expect(capsule.getAttribute('data-revealed')).toBe('true');
  fireEvent.blur(capsule);
  act(() => vi.advanceTimersByTime(300));
  expect(capsule.getAttribute('data-revealed')).toBe('false');
});
