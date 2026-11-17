/**
 * @jest-environment node
 */
import { NatService, type NatServiceDeps, type NatSettings } from '../core/nat';

/** 构造 NAT 设置 */
const createSettings = (patch: Partial<NatSettings> = {}): NatSettings => ({
  enabled: true,
  preferredProtocol: 'auto',
  mappingTtl: 1200,
  gateway: '',
  remapOnNetworkChange: true,
  stunServers: ['stun.example.com:3478'],
  natTypeDetectionEnabled: true,
  portReachabilityCheckEnabled: false,
  portCheckerEndpoints: [],
  autoDiagnostic: false,
  diagnosticIntervalSec: 3600,
  ...patch,
});

/** 构造诊断依赖 */
const createDeps = (
  settings: NatSettings,
  overrides: Partial<NatServiceDeps> = {},
): NatServiceDeps => ({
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
  now: () => 1000,
  ...overrides,
});

/** 构造 STUN 样本 */
const createSamples = () => [
  { ip: '8.8.8.8', port: 5000, server: 'a', elapsedMs: 10 },
  { ip: '8.8.8.8', port: 5000, server: 'b', elapsedMs: 12 },
];

describe('NatService', () => {
  it('诊断成功后分类 NAT 类型并返回映射状态', async () => {
    const service = new NatService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockResolvedValue({
          samples: createSamples(),
          failures: [],
          elapsedMs: 20,
        }),
      }),
    );

    const status = service.getStatus();
    expect(status.mapping.gateway).toBe('192.168.1.1');
    expect(status.capabilities.upnp).toBe(true);

    const snapshot = await service.runDiagnostic();
    expect(snapshot.phase).toBe('succeeded');
    expect(snapshot.lastDiagnostic?.natType).toBe('full-cone');
    expect(snapshot.lastDiagnostic?.externalIp).toBe('8.8.8.8');
    expect(snapshot.lastDiagnostic?.gateway).toBe('192.168.1.1');
    expect(snapshot.history).toHaveLength(1);
    expect(snapshot.nextRunAt).toBe(0);
  });

  it('STUN 全部失败时进入 failed 并记录原因', async () => {
    const service = new NatService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockRejectedValue(new Error('udp blocked')),
      }),
    );
    const snapshot = await service.runDiagnostic();
    expect(snapshot.phase).toBe('failed');
    expect(snapshot.lastError).toContain('STUN');
    expect(snapshot.lastDiagnostic?.errors.length).toBeGreaterThan(0);
  });

  it('端口检查结果写入诊断并影响健康度', async () => {
    const service = new NatService(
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
    expect(snapshot.lastDiagnostic?.portReachability.btListenPort).toBe(
      'reachable',
    );
    expect(snapshot.lastDiagnostic?.portReachability.dhtListenPort).toBe(
      'unknown',
    );
    expect(snapshot.lastDiagnostic?.healthScore).toBe('good');
  });

  it('并发诊断只执行一次', async () => {
    const probeStun = jest.fn().mockResolvedValue({
      samples: createSamples(),
      failures: [],
      elapsedMs: 20,
    });
    const service = new NatService(createDeps(createSettings(), { probeStun }));
    await Promise.all([service.runDiagnostic(), service.runDiagnostic()]);
    expect(probeStun).toHaveBeenCalledTimes(1);
  });

  it('刷新映射调用注入的 remap 并返回最新状态', async () => {
    const remap = jest.fn().mockResolvedValue(undefined);
    const service = new NatService(createDeps(createSettings(), { remap }));
    const result = await service.refreshMapping();
    expect(remap).toHaveBeenCalledTimes(1);
    expect(result.remappedAt).toBe(1000);
    expect(result.engine.btPort).toBe(21301);
    expect(result.mapping.clientActive).toBe(true);
  });

  it('刷新映射失败时记录错误并向上抛出', async () => {
    const service = new NatService(
      createDeps(createSettings(), {
        remap: jest.fn().mockRejectedValue(new Error('gateway offline')),
      }),
    );
    await expect(service.refreshMapping()).rejects.toThrow('gateway offline');
    expect(service.getSnapshot().lastError).toContain('端口映射刷新失败');
  });

  it('持久化后可在新实例恢复诊断历史', async () => {
    const saved: Parameters<NonNullable<NatServiceDeps['persist']>>[0][] = [];
    const service = new NatService(
      createDeps(createSettings(), {
        probeStun: jest.fn().mockResolvedValue({
          samples: createSamples(),
          failures: [],
          elapsedMs: 20,
        }),
        persist: (state) => saved.push(state),
      }),
    );
    await service.runDiagnostic();
    const initialState = saved.at(-1);
    expect(initialState?.history).toHaveLength(1);
    if (!initialState) {
      throw new Error('missing persisted state');
    }

    const restored = new NatService(
      createDeps(createSettings(), { initialState }),
    );
    const snapshot = restored.getSnapshot();
    expect(snapshot.history).toHaveLength(1);
    expect(snapshot.lastDiagnostic?.externalIp).toBe('8.8.8.8');
  });
});
