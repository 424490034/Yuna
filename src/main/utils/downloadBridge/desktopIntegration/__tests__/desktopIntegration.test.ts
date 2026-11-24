import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectAppImageRuntime } from '../../../appImage';
import { getDesktopIntegrationStatus } from '../status';
import {
  getDesktopIntegrationStatus as getStatusFromIndex,
  installDesktopIntegration,
  uninstallDesktopIntegration,
} from '../index';
import { createDesktopIntegrationIo } from '../io';
import {
  assertDesktopSafePath,
  resolveDesktopIntegrationPaths,
} from '../paths';
import type { DesktopIntegrationOptions } from '../types';

/** 仓库根目录 */
const REPO_ROOT = path.join(__dirname, '../../../../../..');

/** Chromium 扩展标识 */
const EXT_ID = 'a'.repeat(32);

/** Firefox 扩展标识 */
const FIREFOX_ID = 'download-bridge@yuna.local';

/**
 * 创建 POSIX 绝对路径临时目录
 * @returns POSIX 绝对路径
 */
const createPosixRoot = (): string => {
  const name = `yuna-desktop-${process.pid}-${Date.now()}-${Math.random()
    .toString(16)
    .slice(2)}`;
  const root =
    process.platform === 'win32'
      ? path.posix.join('/', name)
      : path.join(os.tmpdir(), name);
  fs.mkdirSync(root, { recursive: true });
  return root;
};

/**
 * 创建测试选项
 * @param home 用户目录
 * @param overrides 覆盖项
 * @returns 路径参数
 */
const createOptions = (
  home: string,
  overrides: Partial<DesktopIntegrationOptions> = {},
): DesktopIntegrationOptions => ({
  platform: 'linux',
  homeDir: home,
  userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-desktop-native-')),
  repoRoot: REPO_ROOT,
  env: {
    APPIMAGE: path.posix.join(home, 'Applications', 'Yuna.AppImage'),
    XDG_CONFIG_HOME: path.posix.join(home, '.config'),
  },
  ...overrides,
});

describe('AppImage 检测补充可执行路径', () => {
  it('环境变量缺失时可从 .AppImage 可执行路径识别', () => {
    const detected = detectAppImageRuntime({
      platform: 'linux',
      env: {},
      execPath: '/home/user/Applications/Yuna.AppImage',
    });
    expect(detected).toEqual({
      isAppImage: true,
      appImagePath: '/home/user/Applications/Yuna.AppImage',
    });
  });

  it('非 Linux 仍不识别可执行路径', () => {
    expect(
      detectAppImageRuntime({
        platform: 'win32',
        env: {},
        execPath: 'C:\\Yuna\\Yuna.AppImage',
      }),
    ).toEqual({ isAppImage: false, appImagePath: null });
  });
});

// Linux 桌面集成依赖 POSIX 根路径与 Linux 原生主机注册，Windows 上无法真实写入
const linuxSuite = process.platform === 'linux' ? describe : describe.skip;
linuxSuite('Linux 桌面集成安装与卸载', () => {
  let home: string;

  beforeEach(() => {
    home = createPosixRoot();
  });

  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('写入桌面入口、图标、协议与原生主机清单', async () => {
    const options = createOptions(home);
    const result = await installDesktopIntegration(
      {
        browsers: ['chrome', 'firefox'],
        extensionIds: { chrome: [EXT_ID], firefox: [FIREFOX_ID] },
      },
      options,
    );
    expect(result.ok).toBe(true);
    expect(result.desktopEntry).toBe(true);
    expect(result.icon).toBe(true);
    expect(result.protocols).toEqual(['yuna', 'magnet']);
    expect(result.nativeHost?.ok).toBe(true);

    const paths = resolveDesktopIntegrationPaths(options);
    const desktop = fs.readFileSync(paths.desktopEntryPath, 'utf8');
    expect(desktop).toContain('X-Yuna-Managed=true');
    expect(desktop).toContain('x-scheme-handler/yuna');
    expect(desktop).toContain('x-scheme-handler/magnet');
    expect(desktop).toContain(path.posix.join(home, 'Applications', 'Yuna.AppImage'));
    expect(fs.statSync(paths.iconPath).size).toBeGreaterThan(0);

    const chromeManifest = path.posix.join(
      home,
      '.config',
      'google-chrome/NativeMessagingHosts',
      'com.yuna.download_host.chrome.json',
    );
    expect(fs.existsSync(chromeManifest)).toBe(true);

    const status = await getStatusFromIndex(options);
    expect(status.supported).toBe(true);
    expect(status.runtimeKind).toBe('appimage');
    expect(status.desktopEntryInstalled).toBe(true);
    expect(status.iconInstalled).toBe(true);
    expect(status.protocolHandlerInstalled).toBe(true);
    expect(status.nativeHostInstalled).toBe(true);
    expect(status.nativeHostBrowsers.sort()).toEqual(['chrome', 'firefox']);

    const uninstalled = await uninstallDesktopIntegration(options);
    expect(uninstalled.ok).toBe(true);
    expect(uninstalled.removedDesktopEntry).toBe(true);
    expect(uninstalled.removedIcon).toBe(true);
    expect(uninstalled.removedNativeHost).toBe(true);
    expect(fs.existsSync(paths.desktopEntryPath)).toBe(false);
    expect(fs.existsSync(paths.iconPath)).toBe(false);
    expect(fs.existsSync(chromeManifest)).toBe(false);
  });

  it('重复安装保持幂等', async () => {
    const options = createOptions(home);
    await installDesktopIntegration({ extensionIds: {} }, options);
    const paths = resolveDesktopIntegrationPaths(options);
    const firstDesktop = fs.readFileSync(paths.desktopEntryPath, 'utf8');
    const firstIconSize = fs.statSync(paths.iconPath).size;
    const second = await installDesktopIntegration({ extensionIds: {} }, options);
    expect(second.ok).toBe(true);
    expect(fs.readFileSync(paths.desktopEntryPath, 'utf8')).toBe(firstDesktop);
    expect(fs.statSync(paths.iconPath).size).toBe(firstIconSize);
    const state = JSON.parse(fs.readFileSync(paths.statePath, 'utf8')) as {
      files: string[];
    };
    expect(state.files).toHaveLength(2);
  });

  it('拒绝覆盖非本项目桌面入口', async () => {
    const options = createOptions(home);
    const paths = resolveDesktopIntegrationPaths(options);
    fs.mkdirSync(path.dirname(paths.desktopEntryPath), { recursive: true });
    fs.writeFileSync(paths.desktopEntryPath, '[Desktop Entry]\nName=Other\n');
    const result = await installDesktopIntegration({ extensionIds: {} }, options);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('foreign-desktop-entry');
    expect(fs.readFileSync(paths.desktopEntryPath, 'utf8')).toContain(
      'Name=Other',
    );
  });

  it('XDG_DATA_HOME 越出用户目录时回退默认目录', () => {
    const options = createOptions(home, {
      env: { APPIMAGE: path.posix.join(home, 'Yuna.AppImage'), XDG_DATA_HOME: '/etc' },
    });
    const paths = resolveDesktopIntegrationPaths(options);
    expect(paths.dataHome).toBe(path.posix.join(home, '.local/share'));
    expect(paths.desktopEntryPath.startsWith('/etc')).toBe(false);
    expect(() => assertDesktopSafePath('relative/path', '主目录', 'linux')).toThrow(
      '必须是安全的绝对路径',
    );
    expect(() =>
      assertDesktopSafePath('/home/user/../../etc', '主目录', 'linux'),
    ).toThrow('必须是安全的绝对路径');
  });

  it('卸载失败时回滚已删除的桌面入口', async () => {
    const options = createOptions(home);
    await installDesktopIntegration({ extensionIds: {} }, options);
    const paths = resolveDesktopIntegrationPaths(options);
    const baseIo = createDesktopIntegrationIo();
    const io = {
      ...baseIo,
      remove: async (target: string) => {
        if (target === paths.iconPath) {
          throw new Error('模拟删除失败');
        }
        await baseIo.remove(target);
      },
    };
    const result = await uninstallDesktopIntegration({ ...options, io });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('remove-failed');
    expect(fs.existsSync(paths.desktopEntryPath)).toBe(true);
    expect(fs.existsSync(paths.iconPath)).toBe(true);
  });

  it('普通 Linux 安装包可安装并标明运行形态', async () => {
    const options = createOptions(home, {
      env: { XDG_CONFIG_HOME: path.posix.join(home, '.config') },
      execPath: path.posix.join(home, 'opt', 'yuna'),
    });
    const result = await installDesktopIntegration({ extensionIds: {} }, options);
    expect(result.ok).toBe(true);
    const status = await getDesktopIntegrationStatus(options);
    expect(status.runtimeKind).toBe('linux-package');
    expect(status.warnings).toContain('当前以 Linux 安装包方式运行，桌面入口将指向当前可执行文件。');
  });
});

describe('非 Linux 平台降级', () => {
  it('Windows 上拒绝安装且状态标记不支持', async () => {
    const home = path.join(os.tmpdir(), `yuna-desktop-win-${Date.now()}`);
    fs.mkdirSync(home, { recursive: true });
    const options: DesktopIntegrationOptions = {
      platform: 'win32',
      homeDir: home,
      userDataDir: home,
      repoRoot: REPO_ROOT,
      env: {},
    };
    const result = await installDesktopIntegration({ extensionIds: {} }, options);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('unsupported-platform');
    const status = await getDesktopIntegrationStatus(options);
    expect(status.supported).toBe(false);
    expect(status.runtimeKind).toBe('unsupported');
    expect(status.warnings.length).toBeGreaterThan(0);
    fs.rmSync(home, { recursive: true, force: true });
  });
});
