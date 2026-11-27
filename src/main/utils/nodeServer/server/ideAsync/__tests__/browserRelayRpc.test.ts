// info Browser Relay RPC 测试：扩展安装/升级使用随包引擎版本，不依赖 worker 启动

/** 随包引擎版本读取替身 */
const mockReadBundledEngineVersion = jest.fn(async () => '18.20.2');
/** worker 引擎版本读取替身 */
const mockGetEngineVersion = jest.fn(async () => '18.20.2');
/** Relay 启动替身 */
const mockEnsureBrowserRelay = jest.fn(async () => ({ running: true, connected: false }));
/** 旧扩展安装替身 */
const mockInstallBrowserRelayExtension = jest.fn(async () => 'C:\\relay-extension');
/** v2 扩展安装替身 */
const mockInstallV2BrowserRelayExtension = jest.fn(async () => ({
  ok: true,
  installed: true,
  dir: 'C:\\relay-v2',
}));
/** Relay 状态替身 */
const mockReadBrowserRelayStatus = jest.fn(async () => ({
  service: { url: 'http://127.0.0.1:9224', running: false, connected: false },
  extension: { installed: false, dir: 'C:\\relay-v2', needsUpdate: false, needsReload: false },
  upgrade: { action: 'none', reason: 'in-sync', autoReload: false },
  browser: { kind: 'unsupported', label: 'unsupported' },
}));
/** 扩展重载替身 */
const mockRequestDownloadExtensionReload = jest.fn(() => 1);

jest.mock('../../../../ai/tools/ide/engineVersion', () => ({
  readBundledEngineVersion: mockReadBundledEngineVersion,
}));

jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    getEngineVersion: mockGetEngineVersion,
    ensureBrowserRelay: mockEnsureBrowserRelay,
  }),
}));

jest.mock('../../../../aiRuntime/ide/browser/browserRelayCore', () => ({
  installBrowserRelayExtension: mockInstallBrowserRelayExtension,
  openBrowserExtensionsPage: jest.fn(async () => true),
  openBrowserRelayExtensionFolder: jest.fn(async () => true),
  readBrowserRelayStatus: mockReadBrowserRelayStatus,
  resolveBrowserRelayEngineBuild: jest.fn(() => '2.4.0+test'),
}));

jest.mock('../../../../aiRuntime/ide/browser/browserRelayUpgradeAssembly', () => ({
  ensureBrowserRelayExtensionUpgrade: jest.fn(async () => ({
    action: 'none',
    reason: 'in-sync',
    wrote: false,
  })),
}));

jest.mock('../../../../aiRuntime/ide/browser/v2/actions', () => ({
  installV2BrowserRelayExtension: mockInstallV2BrowserRelayExtension,
  installV2BrowserRelayNativeHost: jest.fn(),
  rollbackV2BrowserRelayExtension: jest.fn(),
  rollbackV2BrowserRelayNativeHost: jest.fn(),
  uninstallV2BrowserRelayNativeHost: jest.fn(),
}));

jest.mock('../../../../downloadBridge/extensionReload', () => ({
  requestDownloadExtensionReload: mockRequestDownloadExtensionReload,
}));

import handle from '../browserRelayRpc';

/** 构造 RPC 入参（只覆写 body） */
function makeProps(body: Record<string, unknown>): Parameters<typeof handle>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof handle>[0];
}

beforeEach(() => {
  mockReadBundledEngineVersion.mockClear();
  mockGetEngineVersion.mockClear();
  mockEnsureBrowserRelay.mockClear();
  mockInstallBrowserRelayExtension.mockClear();
  mockInstallV2BrowserRelayExtension.mockClear();
  mockReadBrowserRelayStatus.mockClear();
  mockRequestDownloadExtensionReload.mockClear();
});

describe('browserRelayRpc 扩展安装', () => {
  it('install 使用随包引擎版本且不启动 worker', async () => {
    const result = await handle(makeProps({ action: 'install' }));

    expect(mockInstallBrowserRelayExtension).toHaveBeenCalledWith('18.20.2', '2.4.0+test');
    expect(mockGetEngineVersion).not.toHaveBeenCalled();
    expect(mockRequestDownloadExtensionReload).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });

  it('installV2 使用随包引擎版本且不启动 worker', async () => {
    const result = await handle(makeProps({ action: 'installV2' }));

    expect(mockInstallV2BrowserRelayExtension).toHaveBeenCalledWith('18.20.2', '2.4.0+test');
    expect(mockGetEngineVersion).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it('随包清单缺失时才回退 worker 握手版本', async () => {
    mockReadBundledEngineVersion.mockResolvedValueOnce('');
    mockGetEngineVersion.mockResolvedValueOnce('18.18.9');

    await handle(makeProps({ action: 'install' }));

    expect(mockGetEngineVersion).toHaveBeenCalledTimes(1);
    expect(mockInstallBrowserRelayExtension).toHaveBeenCalledWith('18.18.9', '2.4.0+test');
  });
});
