// info 常用浏览器自动连接测试：安装后延迟启动、连接失败重试 3 次、未安装不启动

/** 自动连接依赖替身 */
const mockEnsure = jest.fn();
const mockInstalled = jest.fn(async () => true);
const mockStatus = jest.fn(async () => ({ service: { connected: false } }));
const mockUpgrade = jest.fn(async () => ({ action: 'none', reason: 'in-sync', wrote: false }));
const mockEnsureNativeHost = jest.fn(async () => ({ ok: true, repaired: false }));

jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    ensureBrowserRelay: mockEnsure,
    getEngineVersion: async () => '18.18.9',
  }),
}));

jest.mock('../../settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: () => ({
    browserEngine: 'external',
    externalBrowserMode: 'auto',
    computerEnabled: false,
  }),
}));

jest.mock('../browserRelayCore', () => ({
  isBrowserRelayExtensionInstalled: mockInstalled,
  readBrowserRelayStatus: mockStatus,
  resolveBrowserRelayEngineBuild: () => '2.4.0+test',
}));

jest.mock('../browserRelayUpgradeAssembly', () => ({
  ensureBrowserRelayExtensionUpgrade: mockUpgrade,
}));

jest.mock('../v2/actions', () => ({
  ensureV2BrowserRelayNativeHost: mockEnsureNativeHost,
}));

describe('browserRelayBoot', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();
    mockEnsure.mockReset();
    mockInstalled.mockReset();
    mockStatus.mockReset();
    mockUpgrade.mockReset();
    mockEnsureNativeHost.mockReset();
    mockInstalled.mockResolvedValue(true);
    mockEnsureNativeHost.mockResolvedValue({ ok: true, repaired: false });
    mockStatus.mockResolvedValue({ service: { connected: false } });
    mockEnsure.mockResolvedValue({ running: true, connected: false });
    mockUpgrade.mockResolvedValue({ action: 'none', reason: 'in-sync', wrote: false });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('启动后延迟连接，失败重试 3 次', async () => {
    const { scheduleBrowserRelayAutoConnect } = await import('../browserRelayBoot');
    scheduleBrowserRelayAutoConnect();
    await jest.advanceTimersByTimeAsync(12_000);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockUpgrade.mock.invocationCallOrder[0]).toBeLessThan(
      mockEnsure.mock.invocationCallOrder[0],
    );
    expect(mockEnsureNativeHost).toHaveBeenCalled();
    expect(mockEnsureNativeHost.mock.invocationCallOrder[0]).toBeLessThan(
      mockEnsure.mock.invocationCallOrder[0],
    );

    await jest.advanceTimersByTimeAsync(5_000);
    expect(mockEnsure).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(mockEnsure).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(15_000);
    expect(mockEnsure).toHaveBeenCalledTimes(4);
  });

  it('连接前先执行扩展升级，升级失败不阻断连接', async () => {
    mockUpgrade.mockRejectedValue(new Error('probe failed'));
    mockEnsure.mockResolvedValue({ running: true, connected: true });
    const {
      getBrowserRelayAutoConnectSnapshot,
      scheduleBrowserRelayAutoConnect,
    } = await import('../browserRelayBoot');

    scheduleBrowserRelayAutoConnect();
    await jest.advanceTimersByTimeAsync(12_000);

    expect(mockUpgrade).toHaveBeenCalledWith('18.18.9', '2.4.0+test');
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(getBrowserRelayAutoConnectSnapshot().status).toBe('connected');
  });

  it('扩展未安装时不启动 worker', async () => {
    mockInstalled.mockResolvedValue(false);
    const { scheduleBrowserRelayAutoConnect } = await import('../browserRelayBoot');
    scheduleBrowserRelayAutoConnect();
    await jest.advanceTimersByTimeAsync(12_000);
    expect(mockEnsure).not.toHaveBeenCalled();
  });

  it('连接成功后停止重试', async () => {
    mockEnsure.mockResolvedValue({ running: true, connected: true });
    const { scheduleBrowserRelayAutoConnect } = await import('../browserRelayBoot');
    scheduleBrowserRelayAutoConnect();
    await jest.advanceTimersByTimeAsync(12_000);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
  });

  it('暴露调度状态并在释放后清理定时器', async () => {
    mockEnsure.mockResolvedValue({ running: true, connected: true });
    const {
      disposeBrowserRelayAutoConnect,
      getBrowserRelayAutoConnectSnapshot,
      scheduleBrowserRelayAutoConnect,
    } = await import('../browserRelayBoot');

    scheduleBrowserRelayAutoConnect();
    expect(getBrowserRelayAutoConnectSnapshot()).toMatchObject({
      status: 'scheduled',
      attempts: 0,
    });
    await jest.advanceTimersByTimeAsync(12_000);
    expect(getBrowserRelayAutoConnectSnapshot()).toMatchObject({
      status: 'connected',
      attempts: 1,
    });

    disposeBrowserRelayAutoConnect();
    expect(getBrowserRelayAutoConnectSnapshot().status).toBe('disposed');
    scheduleBrowserRelayAutoConnect();
    await jest.advanceTimersByTimeAsync(12_000);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
  });
});
