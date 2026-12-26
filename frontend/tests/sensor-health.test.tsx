import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Dashboard } from '../src/pages/Dashboard';
import { SensorCard } from '../src/components/dashboard/SensorCard';
import { ThemeProvider } from '../src/hooks/useTheme';
import { countHealthyChannels, isMetricHealthy } from '../src/lib/sensors';

const mockLatest = vi.hoisted(() => ({
  value: null as null | {
    time: string;
    temp: number;
    air_humi: number;
    soil_humi: number;
    light: number;
    ph: number;
    co2: number;
    health_mask?: number | null;
  },
  lastBackfill: null as null | {
    receivedAt: number;
    dataTime: string | number | null;
    count: number;
  },
}));

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: 'dean3002' }, logout: vi.fn() }),
}));
vi.mock('../src/hooks/useAlerts', () => ({
  useAlerts: () => ({
    summary: { unconfirmed: 0, active_metrics: [] },
    refresh: vi.fn(),
    onAlerts: vi.fn(),
  }),
}));
vi.mock('../src/hooks/useDeviceControl', () => ({
  useDeviceControl: () => ({
    devices: [],
    refresh: vi.fn(),
    onDeviceAck: vi.fn(),
    onDeviceCommand: vi.fn(),
    onAutomationUpdate: vi.fn(),
    mode: 'manual',
    rules: [],
    toggle: vi.fn(),
  }),
}));
vi.mock('../src/hooks/useDashboardData', () => ({
  useDashboardData: () => ({
    latest: mockLatest.value,
    lastBackfill: mockLatest.lastBackfill,
    stats: {},
    ranges: {
      temp: { name: '空气温度', unit: '℃', bands: [{ max: 10, state: 'warning', text: '偏低' }, { max: 32, state: 'good', text: '适宜' }, { max: null, state: 'alert', text: '过高' }] },
      light: { name: '光照强度', unit: 'lux', bands: [{ max: 200, state: 'warning', text: '偏暗' }, { max: 50000, state: 'good', text: '适宜' }, { max: null, state: 'alert', text: '过强' }] },
      soil_humi: { name: '土壤湿度', unit: '%', bands: [{ max: 30, state: 'warning', text: '偏干' }, { max: 70, state: 'good', text: '适宜' }, { max: null, state: 'alert', text: '偏湿' }] },
    },
    loading: false,
    errors: [],
    status: 'connected',
    liveData: null,
    refresh: vi.fn(),
  }),
}));
vi.mock('../src/components/dashboard/DeviceControlPanel', () => ({
  DeviceControlPanel: () => <div data-testid="mock-device-panel" />,
}));

describe('Node heartbeat & per-sensor hardware health presentation', () => {
  beforeEach(() => {
    mockLatest.value = null;
    mockLatest.lastBackfill = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('decodes 5-bit sensor health bitmask with backward compatibility', () => {
    expect(isMetricHealthy('light', undefined)).toBe(true);
    expect(isMetricHealthy('light', null)).toBe(true);
    expect(countHealthyChannels(null)).toBeNull();

    // 0x1A = 0b11010 -> bit0 (light) & bit2 (soil_humi) faulted; bit1 (temp/air_humi), bit3 (co2), bit4 (ph) healthy
    expect(countHealthyChannels(0x1a)).toBe(3);
    expect(isMetricHealthy('light', 0x1a)).toBe(false);
    expect(isMetricHealthy('soil_humi', 0x1a)).toBe(false);
    expect(isMetricHealthy('temp', 0x1a)).toBe(true);
    expect(isMetricHealthy('air_humi', 0x1a)).toBe(true);
    expect(isMetricHealthy('co2', 0x1a)).toBe(true);
    expect(isMetricHealthy('ph', 0x1a)).toBe(true);
  });

  it('renders fault badge and placeholder dash on a faulted SensorCard', () => {
    render(<SensorCard metric="light" value={0} faulted onClick={vi.fn()} />);
    expect(screen.getByText('传感器故障')).toBeTruthy();
    expect(screen.getByText('传感器离线 · 已跳过联动')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('shows node online status and marks only faulted channels without false threshold alerts', () => {
    mockLatest.value = {
      time: new Date(Date.now() - 2000).toISOString(),
      temp: 24.5,
      air_humi: 52.0,
      soil_humi: 0.0,
      light: 0.0,
      ph: 6.8,
      co2: 420,
      health_mask: 0x1a, // light & soil_humi faulted -> 3/5 healthy
    };

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    expect(screen.getByText(/节点在线/)).toBeTruthy();
    expect(screen.getByText('传感 3/5 正常')).toBeTruthy();
    expect(screen.getByText('2 项传感器故障')).toBeTruthy();
    expect(screen.getAllByText('传感器故障')).toHaveLength(2);
    expect(screen.getAllByText('未接入 / 故障')).toHaveLength(2);
  });

  it('flags node offline in topbar and status banner when latest reading is older than 15s', () => {
    mockLatest.value = {
      time: new Date(Date.now() - 25000).toISOString(),
      temp: 24.5,
      air_humi: 52.0,
      soil_humi: 45.0,
      light: 800,
      ph: 6.8,
      co2: 420,
      health_mask: 0x1f,
    };

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    expect(screen.getByText(/节点离线 · 已失联/)).toBeTruthy();
    expect(screen.getByText('采集节点离线')).toBeTruthy();
    expect(screen.getByText(/采集节点超过 15 秒未上报新数据/)).toBeTruthy();
  });

  it('distinguishes active gateway historical backfill from full offline disconnect', () => {
    const oldIso = new Date(Date.now() - 240000).toISOString();
    mockLatest.value = {
      time: oldIso,
      temp: 18.0,
      air_humi: 51.2,
      soil_humi: 45.0,
      light: 300,
      ph: 6.8,
      co2: 364,
      health_mask: 0x1f,
    };
    mockLatest.lastBackfill = {
      receivedAt: Date.now() - 1500,
      dataTime: oldIso,
      count: 6,
    };

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    expect(screen.getByText('历史补传中 · 节点未上报')).toBeTruthy();
    expect(screen.getByText('网关补传中（节点离线）')).toBeTruthy();
    expect(screen.getByText('历史缓存补传中')).toBeTruthy();
    expect(screen.getByText(/网关在线，正在回补断网期间的 Flash 历史缓存/)).toBeTruthy();
    expect(screen.queryByText(/采集节点超过 15 秒未上报新数据/)).toBeNull();
  });

  it('shows online status alongside background backfill badge when live and backfill overlap', () => {
    const nowIso = new Date(Date.now() - 2000).toISOString();
    const oldIso = new Date(Date.now() - 180000).toISOString();
    mockLatest.value = {
      time: nowIso,
      temp: 22.0,
      air_humi: 55.0,
      soil_humi: 48.0,
      light: 600,
      ph: 6.8,
      co2: 410,
      health_mask: 0x1f,
    };
    mockLatest.lastBackfill = {
      receivedAt: Date.now() - 1500,
      dataTime: oldIso,
      count: 3,
    };

    render(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    expect(screen.getByText(/节点在线/)).toBeTruthy();
    expect(screen.getByText('历史缓存补传中')).toBeTruthy();
    expect(screen.getByText(/同时网关正在后台回补断网期间的 Flash 历史缓存/)).toBeTruthy();
  });
});
