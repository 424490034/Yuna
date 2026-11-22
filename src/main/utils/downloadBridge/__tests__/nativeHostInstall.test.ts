import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getNativeHostStatus,
  installNativeHost,
  uninstallNativeHost,
  type NativeHostPermissionAdapter,
  type NativeHostRegistryAdapter,
} from '../nativeHost';

/** 仓库根目录 */
const REPO_ROOT = path.join(__dirname, '../../../../..');

/** Chromium 扩展标识 */
const EXT_ID = 'a'.repeat(32);

/** Firefox 扩展标识 */
const FIREFOX_ID = 'download-bridge@yuna.local';

/** 测试固定扩展标识 */
const IDENTITY = { chrome: EXT_ID, edge: EXT_ID, firefox: FIREFOX_ID };

/** 测试用临时根目录集合 */
interface TestRoots {
  /** 原生路径临时目录（用于 userDataDir） */
  native: string;
  /** POSIX 绝对路径临时根目录（用于主目录与配置目录） */
  posix: string;
}

/**
 * 创建原生路径临时目录
 * @returns 绝对路径
 */
const createNativeRoot = (): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-native-host-'));

/**
 * 创建 POSIX 绝对路径临时目录
 * @returns POSIX 绝对路径
 */
const createPosixRoot = (): string => {
  const name = `yuna-native-host-posix-${process.pid}-${Date.now()}-${Math.random()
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
 * 创建测试根目录
 * @returns 根目录集合
 */
const createRoots = (): TestRoots => ({
  native: createNativeRoot(),
  posix: createPosixRoot(),
});

/**
 * 清理测试根目录
 * @param roots 根目录集合
 */
const removeRoots = (roots: TestRoots): void => {
  fs.rmSync(roots.native, { recursive: true, force: true });
  fs.rmSync(roots.posix, { recursive: true, force: true });
};

/**
 * 创建记录权限调用的适配器
 * @param calls 调用记录
 * @returns 权限适配器
 */
const createPermissionAdapter = (
  calls: Array<{ target: string; mode: number }>,
): NativeHostPermissionAdapter => ({
  chmod: async (target, mode) => {
    calls.push({ target, mode });
  },
  mode: () => 0o755,
});

describe('原生消息主机 POSIX 安装与卸载', () => {
  let roots: TestRoots;

  beforeEach(() => {
    roots = createRoots();
  });

  afterEach(() => {
    removeRoots(roots);
  });

  it('Linux 安装写入 XDG/Mozilla 清单并生成可执行 shell 启动器', async () => {
    const chmodCalls: Array<{ target: string; mode: number }> = [];
    const xdg = path.posix.join(roots.posix, '.config-custom');
    const options = {
      platform: 'linux' as const,
      userDataDir: roots.native,
      homeDir: roots.posix,
      env: { XDG_CONFIG_HOME: xdg },
      repoRoot: REPO_ROOT,
      extensionIdentity: IDENTITY,
      permissions: createPermissionAdapter(chmodCalls),
    };

    const result = await installNativeHost(
      { extensionIds: { chrome: [EXT_ID], firefox: [FIREFOX_ID] } },
      options,
    );

    expect(result.ok).toBe(true);
    expect([...result.installed].sort()).toEqual(['chrome', 'firefox']);
    expect(result.launcherKind).toBe('sh');
    expect(result.warnings).toEqual([]);

    const launcherPath = path.join(
      roots.native,
      'download-bridge',
      'native-host',
      'yuna-native-host.sh',
    );
    expect(fs.existsSync(launcherPath)).toBe(true);
    expect(fs.readFileSync(launcherPath, 'utf8')).toContain('#!/bin/sh');
    expect(chmodCalls).toEqual([{ target: launcherPath, mode: 0o755 }]);

    const chromeManifest = path.posix.join(
      xdg,
      'google-chrome/NativeMessagingHosts',
      'com.yuna.download_host.chrome.json',
    );
    const firefoxManifest = path.posix.join(
      roots.posix,
      '.mozilla/native-messaging-hosts',
      'com.yuna.download_host.firefox.json',
    );
    expect(fs.existsSync(chromeManifest)).toBe(true);
    expect(fs.existsSync(firefoxManifest)).toBe(true);

    const status = await getNativeHostStatus(options);
    expect(status.supported).toBe(true);
    expect(status.launcherKind).toBe('sh');
    expect(status.launcherExecutable).toBe(true);
    expect(status.extensionIds.chrome).toEqual([EXT_ID]);
    expect(status.extensionIds.firefox).toEqual([FIREFOX_ID]);
    expect(status.fixedExtensionIds).toEqual(IDENTITY);
    expect(
      status.browsers.find((item) => item.browser === 'chrome')?.registered,
    ).toBe(true);

    const uninstalled = await uninstallNativeHost(['chrome', 'firefox'], options);
    expect(uninstalled.ok).toBe(true);
    expect([...uninstalled.removed].sort()).toEqual(['chrome', 'firefox']);
    expect(uninstalled.cleaned).toBe(true);
    expect(fs.existsSync(chromeManifest)).toBe(false);
    expect(fs.existsSync(firefoxManifest)).toBe(false);
    expect(fs.existsSync(launcherPath)).toBe(false);
  });

  it('Chromium 扩展标识与固定标识不一致时拒绝安装', async () => {
    const options = {
      platform: 'linux' as const,
      userDataDir: roots.native,
      homeDir: roots.posix,
      repoRoot: REPO_ROOT,
      extensionIdentity: IDENTITY,
      permissions: createPermissionAdapter([]),
    };

    const result = await installNativeHost(
      { extensionIds: { chrome: ['b'.repeat(32)], firefox: [FIREFOX_ID] } },
      options,
    );

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('extension-id-mismatch');
    expect(result.installed).toEqual([]);
  });

  it('Firefox 固定标识保持绑定，不受 Chromium 固定标识影响', async () => {
    const options = {
      platform: 'linux' as const,
      userDataDir: roots.native,
      homeDir: roots.posix,
      repoRoot: REPO_ROOT,
      extensionIdentity: IDENTITY,
      permissions: createPermissionAdapter([]),
    };

    const result = await installNativeHost(
      { extensionIds: { firefox: [FIREFOX_ID] } },
      options,
    );

    expect(result.ok).toBe(true);
    expect(result.installed).toEqual(['firefox']);
  });

  it('macOS 安装写入 Application Support 清单目录', async () => {
    const options = {
      platform: 'darwin' as const,
      userDataDir: roots.native,
      homeDir: roots.posix,
      repoRoot: REPO_ROOT,
      extensionIdentity: IDENTITY,
      permissions: createPermissionAdapter([]),
    };

    const result = await installNativeHost(
      { extensionIds: { edge: [EXT_ID] } },
      options,
    );

    expect(result.ok).toBe(true);
    expect(result.installed).toEqual(['edge']);
    const manifestPath = path.posix.join(
      roots.posix,
      'Library/Application Support/Microsoft Edge/NativeMessagingHosts',
      'com.yuna.download_host.edge.json',
    );
    expect(fs.existsSync(manifestPath)).toBe(true);

    const status = await getNativeHostStatus(options);
    expect(status.browsers.find((item) => item.browser === 'edge')?.registered).toBe(
      true,
    );
  });
});

describe('原生消息主机 Windows 命令脚本兼容性', () => {
  let roots: TestRoots;

  beforeEach(() => {
    roots = createRoots();
  });

  afterEach(() => {
    removeRoots(roots);
  });

  it('仅存在命令脚本时提示兼容风险且不声明启动器可用', async () => {
    const registryCalls: Array<{
      type: 'write' | 'delete';
      browser: string;
      manifestPath?: string;
    }> = [];
    const registry: NativeHostRegistryAdapter = {
      read: async () => null,
      write: async (browser, manifestPath) => {
        registryCalls.push({ type: 'write', browser, manifestPath });
        return true;
      },
      delete: async (browser) => {
        registryCalls.push({ type: 'delete', browser });
        return true;
      },
    };
    const options = {
      platform: 'win32' as const,
      userDataDir: roots.native,
      repoRoot: REPO_ROOT,
      exists: () => false,
      registry,
      extensionIdentity: IDENTITY,
      permissions: createPermissionAdapter([]),
    };

    const result = await installNativeHost(
      { extensionIds: { chrome: [EXT_ID] } },
      options,
    );
    expect(result.ok).toBe(true);
    expect(result.launcherKind).toBe('cmd');
    expect(result.warnings?.[0]).toContain('.cmd');
    expect(registryCalls).toHaveLength(1);
    expect(registryCalls[0].browser).toBe('chrome');
    expect(registryCalls[0].manifestPath).toBe(
      path.join(
        roots.native,
        'download-bridge',
        'native-host',
        'com.yuna.download_host.chrome.json',
      ),
    );

    const status = await getNativeHostStatus(options);
    expect(status.launcherKind).toBe('cmd');
    expect(status.launcherExecutable).toBe(false);
    expect(status.warnings.some((item) => item.includes('.cmd'))).toBe(true);

    const uninstalled = await uninstallNativeHost(['chrome'], options);
    expect(uninstalled.ok).toBe(true);
    expect(uninstalled.removed).toEqual(['chrome']);
    expect(uninstalled.cleaned).toBe(true);
    expect(
      registryCalls.some(
        (call) => call.type === 'delete' && call.browser === 'chrome',
      ),
    ).toBe(true);
  });
});
