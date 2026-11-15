import { NatDiagnosticsService, type NatDiagnosticsDeps } from '..';
import { DEFAULT_NAT_SETTINGS } from '../../settings';
import type { NatSettings } from '../../settings/types';
import type { NatDiagnosticsPersistedState } from '../persistence';

/** 构造 NAT 设置 */
const createSettings = (patch: Partial<NatSettings> = {}): NatSettings => ({
  ...DEFAULT_NAT_SETTINGS,
  stunServers: ['stun.example.com:3478'],
  natTypeDetectionEnabled: true,
  ...patch,
});

/** 构造诊断依赖 */
const createDeps = (
  settings: NatSettings,
  overrides: Partial<NatDiagnosticsDeps> = {},
): NatDiagnosticsDeps => ({
  getSettings: () => settings,
  getEngine: () => ({ btPort: 21301, dhtPort: 26701, engineRunning: true }),
  getMappingStatus: () => ({
    clientActive: true,
    mappings: { 21301: true, 26701: true },
    lastError: '',
    lastAttemptAt: 0,
    gateway: '192.168.1.1',
  }),
  remap: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

/** 构造 STUN 样本 */
const createSamples = () => [
  { ip: '8.8.8.8', port: 5000, server: 'a', elapsedMs: 10 },
  { ip: '8.8.8.8', port: 5000, server: 'b', elapsedMs: 12 },
];

describe('NatDiagnosticsService', () => {
  it('成功诊断进入 succeeded 并分类 NAT 类型', async () => {
    const service = new NatDiagnosticsService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockResolvedValue({
          samples: createSamples(),
          failures: [],
          elapsedMs: 20,
        }),
      }),
    );
    const snapshot = await service.runDiagnostic();
    expect(snapshot.phase).toBe('succeeded');
    expect(snapshot.lastDiagnostic?.natType).toBe('full-cone');
    expect(snapshot.lastDiagnostic?.externalIp).toBe('8.8.8.8');
    expect(snapshot.lastDiagnostic?.gateway).toBe('192.168.1.1');
    expect(snapshot.history).toHaveLength(1);
  });

  it('STUN 全部失败时进入 failed 并记录原因', async () => {
    const service = new NatDiagnosticsService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockRejectedValue(new Error('udp blocked')),
      }),
    );
    const snapshot = await service.runDiagnostic();
    expect(snapshot.phase).toBe('failed');
    expect(snapshot.lastError).toContain('STUN');
    expect(snapshot.lastDiagnostic?.errors.length).toBeGreaterThan(0);
  });

  it('并发诊断只执行一次', async () => {
    const probeStun = jest.fn().mockResolvedValue({
      samples: createSamples(),
      failures: [],
      elapsedMs: 20,
    });
    const service = new NatDiagnosticsService(
      createDeps(createSettings(), { probeStun }),
    );
    await Promise.all([service.runDiagnostic(), service.runDiagnostic()]);
    expect(probeStun).toHaveBeenCalledTimes(1);
  });

  it('端口可达检查结果写入诊断并影响健康度', async () => {
    const service = new NatDiagnosticsService(
      createDeps(
        createSettings({
          portReachabilityCheckEnabled: true,
          portCheckerEndpoints: ['https://check.example.com/port'],
        }),
        {
          probeStun: jest.fn().mockResolvedValue({
            samples: createSamples(),
            failures: [],
            elapsedMs: 20,
          }),
          checkPort: jest.fn().mockResolvedValue({
            reachability: 'reachable',
            elapsedMs: 5,
            error: '',
          }),
        },
      ),
    );
    const snapshot = await service.runDiagnostic();
    expect(
      snapshot.lastDiagnostic?.portReachability.btListenPort,
    ).toBe('reachable');
    expect(snapshot.lastDiagnostic?.portReachability.dhtListenPort).toBe(
      'unknown',
    );
    expect(snapshot.lastDiagnostic?.healthScore).toBe('good');
  });

  it('自动诊断按间隔调度', async () => {
    jest.useFakeTimers();
    const probeStun = jest.fn().mockResolvedValue({
      samples: createSamples(),
      failures: [],
      elapsedMs: 20,
    });
    const service = new NatDiagnosticsService(
      createDeps(
        createSettings({ autoDiagnostic: true, diagnosticIntervalSec: 300 }),
        { probeStun },
      ),
    );
    service.start();
    expect(service.getSnapshot().phase).toBe('scheduled');
    await jest.advanceTimersByTimeAsync(300000);
    expect(probeStun).toHaveBeenCalledTimes(1);
    service.stop();
    jest.useRealTimers();
  });

  it('运行后持久化并在新实例中恢复历史', async () => {
    const savedStates: NatDiagnosticsPersistedState[] = [];
    const service = new NatDiagnosticsService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockResolvedValue({
          samples: createSamples(),
          failures: [],
          elapsedMs: 20,
        }),
        persist: (state) => savedStates.push(state),
      }),
    );
    await service.runDiagnostic();
    const saved = savedStates.at(-1);
    expect(saved?.history).toHaveLength(1);
    if (!saved) {
      throw new Error('missing persisted state');
    }

    const restored = new NatDiagnosticsService(
      createDeps(createSettings(), {
        initialState: saved,
        probeStun: jest.fn().mockResolvedValue({
          samples: createSamples(),
          failures: [],
          elapsedMs: 20,
        }),
      }),
    );
    const snapshot = restored.getSnapshot();
    expect(snapshot.history).toHaveLength(1);
    expect(snapshot.lastDiagnostic?.externalIp).toBe('8.8.8.8');
    expect(snapshot.lastRunAt).toBeGreaterThan(0);
  });
});
