import type { DashboardView } from '../components/dashboard/Sidebar';

const VALID_VIEWS: ReadonlySet<string> = new Set<DashboardView>([
  'overview',
  'trends',
  'alerts',
  'logs',
]);

export function readDashboardView(search: string = window.location.search): DashboardView {
  const value = new URLSearchParams(search).get('view');
  return value && VALID_VIEWS.has(value) ? (value as DashboardView) : 'overview';
}

export function syncDashboardViewToUrl(view: DashboardView, replace = false): void {
  const params = new URLSearchParams(window.location.search);
  if (view === 'overview') {
    params.delete('view');
  } else {
    params.set('view', view);
  }
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl === currentUrl && !window.location.hash) return;
  if (replace) {
    window.history.replaceState(null, '', nextUrl);
  } else {
    window.history.pushState(null, '', nextUrl);
  }
}
