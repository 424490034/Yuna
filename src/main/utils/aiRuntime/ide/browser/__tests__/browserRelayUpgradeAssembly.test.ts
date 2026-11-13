// info Relay 升级装配测试：无浏览器环境、自动重载与品牌恢复的写盘边界

const mockProbe = jest.fn();
const mockInstall = jest.fn(async () => '');
const mockReadInstalled = jest.fn();
const mockReadSourceName = jest.fn(async () => 'yuna浏览器控件');

jest.mock('../browserRelayCore', () => ({
  installBrowserRelayExtension: mockInstall,
  probeRelayService: mockProbe,
  resolveBrowserRelayExtensionDir: () => 'C:\\user-data\\browser-relay\\extension',
  resolveBrowserRelayExtensionSourceDir: () => 'C:\\app\\resources\\browser-relay-extension',
}));

jest.mock('../browserRelayExtensionFiles', () => ({
  readInstalledRelayExtensionInfo: mockReadInstalled,
  readSourceRelayExtensionName: mockReadSourceName,
}));

import { ensureBrowserRelayExtensionUpgrade } from '../browserRelayUpgradeAssembly';

/** 构造 relay 不可达探活结果 */
function unreachableProbe(): Record<string, unknown> {
  return { reachable: false, running: false, connected: false };
}

/** 构造扩展已连接的探活结果 */
function connectedProbe(extensionVersion: string): Record<string, unknown> {
  return {
    reachable: true,
    running: true,
    connected: true,
    relayVersion: '18.18.9',
    extensionVersion,
    relayProtocol: 1,
    extensionProtocol: 1,
  };
}

describe('ensureBrowserRelayExtensionUpgrade', () => {
  beforeEach(() => {
    mockProbe.mockReset();
    mockInstall.mockReset();
    mockReadInstalled.mockReset();
    mockReadSourceName.mockReset();
    mockInstall.mockResolvedValue('C:\\user-data\\browser-relay\\extension');
    mockReadSourceName.mockResolvedValue('yuna浏览器控件');
  });

  it('引擎版本未知时不做任何探测与写盘', async () => {
    const result = await ensureBrowserRelayExtensionUpgrade('');

    expect(result).toMatchObject({ action: 'none', reason: 'engine-version-unknown', wrote: false });
    expect(mockProbe).not.toHaveBeenCalled();
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('无浏览器环境且安装文件落后时仍可安全原地改写', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.8', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({
      action: 'upgrade',
      wrote: true,
      installedVersion: '18.18.9',
    });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
  });

  it('无浏览器环境且版本已一致时不写盘', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.9', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'none', reason: 'in-sync', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('扩展支持自更新时交给 relay 原地改写，不在应用侧写盘', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.8', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('运行中的扩展低于自更新最低版本时由应用侧改写', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.12.0'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.12.0', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
  });

  it('安装文件比引擎更新时不降级', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.19.0', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'none', reason: 'installed-newer', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('品牌被改写且扩展未运行时恢复 Yuna 品牌', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({
      installed: true,
      version: '18.18.9',
      name: 'OMP Browser Relay',
    });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'none', reason: 'branding-restored', wrote: true });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
  });

  it('旧版本扩展仍在运行时不在应用侧抢写品牌', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({
      installed: true,
      version: '18.18.8',
      name: 'OMP Browser Relay',
    });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
  });
});
