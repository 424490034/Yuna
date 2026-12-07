// info Relay 升级装配测试：无浏览器环境、自动重载与品牌恢复的写盘边界

const mockProbe = jest.fn();
const mockInstall = jest.fn(async () => '');
const mockReadInstalled = jest.fn();
const mockReadSourceName = jest.fn(async () => 'yuna浏览器控件');
const mockReload = jest.fn(() => 1);

jest.mock('../../../../downloadBridge/extensionReload', () => ({
  requestDownloadExtensionReload: mockReload,
}));

jest.mock('../browserRelayCore', () => ({
  installBrowserRelayExtension: mockInstall,
  probeRelayService: mockProbe,
  resolveBrowserRelayExtensionDir: () => 'C:\\user-data\\browser-relay\\extension',
  resolveBrowserRelayExtensionSourceDir: () => 'C:\\app\\resources\\browser-relay-extension',
}));

jest.mock('../browserRelayExtensionFiles', () => ({
  readInstalledRelayExtensionInfo: mockReadInstalled,
  readSourceRelayExtensionName: mockReadSourceName,
  readInstalledManifestHasSidePanel: () => false,
}));

import { ensureBrowserRelayExtensionUpgrade } from '../browserRelayUpgradeAssembly';
import {
  isBrowserRelayReloadPending,
  resetBrowserRelayReloadPending,
} from '../browserRelayReloadState';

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
    cdpClients: 0,
  };
}

/** 构造扩展已连接但有 CDP 客户端（忙碌）的探活结果 */
function busyProbe(extensionVersion: string): Record<string, unknown> {
  return { ...connectedProbe(extensionVersion), cdpClients: 2 };
}

describe('ensureBrowserRelayExtensionUpgrade', () => {
  beforeEach(() => {
    mockProbe.mockReset();
    mockInstall.mockReset();
    mockReadInstalled.mockReset();
    mockReadSourceName.mockReset();
    mockReload.mockClear();
    mockReload.mockReturnValue(1);
    resetBrowserRelayReloadPending();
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
    // info 扩展未连接：只写盘，不请求重载
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('无浏览器环境且版本已一致时不写盘', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.9', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'none', reason: 'in-sync', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
  });

  it('扩展在线且安装文件落后时由应用侧写盘并请求扩展重载', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.8', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: true, installedVersion: '18.18.9' });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('运行中的扩展低于自更新最低版本时由应用侧改写', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.12.0'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.12.0', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
    expect(mockReload).toHaveBeenCalledTimes(1);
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
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('旧版本扩展仍在运行时升级写盘但不抢写品牌，并请求重载', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({
      installed: true,
      version: '18.18.8',
      name: 'OMP Browser Relay',
    });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(isBrowserRelayReloadPending()).toBe(false);
  });

  it('relay 忙碌（有 CDP 客户端）时写盘但延后重载并置待生效标记', async () => {
    mockProbe.mockResolvedValue(busyProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.8', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9');
    expect(mockReload).not.toHaveBeenCalled();
    expect(isBrowserRelayReloadPending()).toBe(true);
  });

  it('文件已一致但扩展仍旧版时空闲补一次重载（不重复写盘）', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.9', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(result).toMatchObject({ action: 'reload', reason: 'extension-running-older', wrote: false });
    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(isBrowserRelayReloadPending()).toBe(false);
  });

  it('文件已一致但忙碌时只置待生效标记', async () => {
    mockProbe.mockResolvedValue(busyProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.9', name: 'yuna浏览器控件' });

    await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockReload).not.toHaveBeenCalled();
    expect(isBrowserRelayReloadPending()).toBe(true);
  });

  it('版本一致但构建变化时重写扩展（不只比版本号）', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({
      installed: true,
      version: '18.18.9',
      build: 'old-build',
      name: 'yuna浏览器控件',
    });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9', 'new-build');

    expect(result).toMatchObject({
      action: 'upgrade',
      reason: 'installed-build-changed',
      wrote: true,
      installedBuild: 'new-build',
    });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9', 'new-build');
  });

  it('旧脚本缺少构建戳时重写一次以补齐', async () => {
    mockProbe.mockResolvedValue(unreachableProbe());
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.9', name: 'yuna浏览器控件' });

    const result = await ensureBrowserRelayExtensionUpgrade('18.18.9', 'new-build');

    expect(result).toMatchObject({
      action: 'upgrade',
      reason: 'installed-build-missing',
      wrote: true,
    });
    expect(mockInstall).toHaveBeenCalledWith('18.18.9', 'new-build');
  });

  it('重载请求未送达（下载桥未连接）时置待生效标记', async () => {
    mockProbe.mockResolvedValue(connectedProbe('18.18.8'));
    mockReadInstalled.mockResolvedValue({ installed: true, version: '18.18.8', name: 'yuna浏览器控件' });
    mockReload.mockReturnValue(0);

    await ensureBrowserRelayExtensionUpgrade('18.18.9');

    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(isBrowserRelayReloadPending()).toBe(true);
  });
});
