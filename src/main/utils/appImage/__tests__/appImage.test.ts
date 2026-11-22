import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APPIMAGE_LAUNCHER_DRIFT_WARNING } from '../detect';
import {
  getNativeHostStatus,
  installNativeHost,
  repairAppImageNativeHostLauncher,
  type NativeHostStatus,
} from '../../downloadBridge/nativeHost';

/** 仓库根目录 */
const REPO_ROOT = path.join(__dirname, '../../../../..');

/** Chromium 扩展标识 */
const EXT_ID = 'a'.repeat(32);

/** 测试用 AppImage 路径 */
const APPIMAGE_PATH = '/home/user/Applications/Yuna.AppImage';

/** 测试用旧挂载运行时 */
const OLD_RUNTIME = '/tmp/.mount_yuna-old/yuna';

/** 测试用新挂载运行时 */
const NEW_RUNTIME = '/tmp/.mount_yuna-new/yuna';

/** 构造已安装的原生主机状态 */
const buildStatus = (): NativeHostStatus => ({
  supported: true,
  platform: 'linux',
  hostName: 'com.yuna.download_host',
  protocolVersion: 1,
  installDirectory: '/tmp/native-host',
  launcherPath: '/tmp/native-host/yuna-native-host.sh',
  launcherKind: 'sh',
  launcherExecutable: true,
  appImageRuntime: true,
  appImagePath: APPIMAGE_PATH,
  launcherDrifted: true,
  launcherRuntimePath: OLD_RUNTIME,
  scriptPath: '/tmp/native-host/host.mjs',
  scriptExists: true,
  browsers: [
    {
      browser: 'chrome',
      registered: true,
      registeredPath: '/tmp/native-host/chrome.json',
      manifestPath: '/tmp/native-host/chrome.json',
      manifestExists: true,
      extensionIds: ['a'.repeat(32)],
    },
  ],
  extensionIds: { chrome: ['a'.repeat(32)], edge: [], firefox: [] },
  fixedExtensionIds: {
    chrome: EXT_ID,
    edge: EXT_ID,
    firefox: 'download-bridge@yuna.local',
  },
  warnings: [],
});

describe('AppImage 原生主机状态提示', () => {
  it('挂载路径变化后状态标记启动器漂移并给出提示', async () => {
    const nativeRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'yuna-appimage-status-'),
    );
    const posixRoot =
      process.platform === 'win32'
        ? path.posix.join('/', `yuna-appimage-${process.pid}-${Date.now()}`)
        : path.join(os.tmpdir(), `yuna-appimage-${process.pid}-${Date.now()}`);
    fs.mkdirSync(posixRoot, { recursive: true });
    const options = {
      platform: 'linux' as const,
      userDataDir: nativeRoot,
      homeDir: posixRoot,
      repoRoot: REPO_ROOT,
      env: { APPIMAGE: APPIMAGE_PATH },
      execPath: OLD_RUNTIME,
      extensionIdentity: {
        chrome: EXT_ID,
        edge: EXT_ID,
        firefox: 'download-bridge@yuna.local',
      },
      permissions: {
        chmod: async () => undefined,
        mode: () => 0o755,
      },
    };
    try {
      const installed = await installNativeHost(
        { extensionIds: { chrome: [EXT_ID] } },
        options,
      );
      expect(installed.ok).toBe(true);
      const status = await getNativeHostStatus({
        ...options,
        execPath: NEW_RUNTIME,
      });
      expect(status.appImageRuntime).toBe(true);
      expect(status.appImagePath).toBe(APPIMAGE_PATH);
      expect(status.launcherDrifted).toBe(true);
      expect(status.warnings).toContain(APPIMAGE_LAUNCHER_DRIFT_WARNING);
    } finally {
      fs.rmSync(nativeRoot, { recursive: true, force: true });
      fs.rmSync(posixRoot, { recursive: true, force: true });
    }
  });
});

describe('AppImage 原生主机启动器重装', () => {
  it('非 AppImage 时不执行重装', async () => {
    const install = jest.fn();
    const getStatus = jest.fn();
    const result = await repairAppImageNativeHostLauncher({
      pathOptions: { platform: 'linux', env: {} },
      install,
      getStatus,
    });
    expect(result).toEqual({
      ok: false,
      repaired: false,
      reason: 'not-appimage',
    });
    expect(getStatus).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('AppImage 路径变化后使用现有扩展标识重写启动器', async () => {
    const install = jest.fn().mockResolvedValue({
      ok: true,
      installed: ['chrome'],
      launcherKind: 'sh',
    });
    const result = await repairAppImageNativeHostLauncher({
      pathOptions: { platform: 'linux', env: { APPIMAGE: APPIMAGE_PATH } },
      getStatus: jest.fn().mockResolvedValue(buildStatus()),
      install,
    });
    expect(result.ok).toBe(true);
    expect(result.repaired).toBe(true);
    expect(install).toHaveBeenCalledWith(
      {
        browsers: ['chrome'],
        extensionIds: buildStatus().extensionIds,
      },
      { platform: 'linux', env: { APPIMAGE: APPIMAGE_PATH } },
    );
  });

  it('重装失败时返回失败原因而不抛出', async () => {
    const result = await repairAppImageNativeHostLauncher({
      pathOptions: { platform: 'linux', env: { APPIMAGE: APPIMAGE_PATH } },
      getStatus: jest.fn().mockResolvedValue(buildStatus()),
      install: jest.fn().mockRejectedValue(new Error('copy failed')),
    });
    expect(result.ok).toBe(false);
    expect(result.repaired).toBe(false);
    expect(result.reason).toBe('reinstall-failed');
    expect(result.error).toBe('copy failed');
  });

  it('未安装原生主机时不执行重装', async () => {
    const install = jest.fn();
    const result = await repairAppImageNativeHostLauncher({
      pathOptions: { platform: 'linux', env: { APPIMAGE: APPIMAGE_PATH } },
      getStatus: jest.fn().mockResolvedValue({
        ...buildStatus(),
        browsers: [],
      }),
      install,
    });
    expect(result.reason).toBe('not-installed');
    expect(install).not.toHaveBeenCalled();
  });
});
