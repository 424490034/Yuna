/**
 * @jest-environment node
 */
// info Browser Relay v2 原生主机生命周期测试：Windows 可执行启动器、升级备份与回滚

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  installRelayNativeHost,
  listRelayNativeHostBackups,
  rollbackRelayNativeHost,
  uninstallRelayNativeHost,
  upgradeRelayNativeHost,
  type RelayNativeHostBrowser,
  type RelayNativeHostRegistry,
} from '../nativeHost';

/** 记录注册表写入的测试适配器 */
function createRegistry(options: { failWrite?: boolean } = {}): RelayNativeHostRegistry & {
  writes: { browser: RelayNativeHostBrowser; manifestPath: string }[];
  deletes: RelayNativeHostBrowser[];
} {
  const writes: { browser: RelayNativeHostBrowser; manifestPath: string }[] = [];
  const deletes: RelayNativeHostBrowser[] = [];
  return {
    writes,
    deletes,
    write: async (browser, manifestPath) => {
      if (options.failWrite) {
        return false;
      }
      writes.push({ browser, manifestPath });
      return true;
    },
    delete: async (browser) => {
      deletes.push(browser);
      return true;
    },
  };
}

/** 创建原生主机源目录 */
async function createSource(root: string, script: string): Promise<string> {
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, 'host.mjs'), script, 'utf8');
  await writeFile(path.join(root, 'host-core.js'), 'module.exports = {};\n', 'utf8');
  return root;
}

/** 写入 Windows 可执行启动器候选 */
async function createWindowsLauncher(root: string, arch = 'x64'): Promise<string> {
  const dir = path.join(root, 'bin', `win32-${arch}`);
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, 'yuna-browser-relay-host.exe');
  await writeFile(target, Buffer.from([0x4d, 0x5a, 0x00, 0x00]));
  return target;
}

/** 读取 Windows 启动器配置 */
async function readLauncherConfig(installDir: string): Promise<Record<string, string>> {
  const raw = await readFile(path.join(installDir, 'launcher.conf'), 'utf8');
  const entries: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const index = line.indexOf('=');
    if (index > 0) {
      entries[line.slice(0, index)] = line.slice(index + 1);
    }
  }
  return entries;
}

describe('Browser Relay v2 原生主机生命周期', () => {
  let tempRoot = '';
  let sourceDir = '';
  let installDir = '';
  let home = '';
  let configHome = '';
  let backupRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-native-lifecycle-'));
    sourceDir = path.join(tempRoot, 'source');
    installDir = path.join(tempRoot, 'userData', 'browser-relay', 'native-host');
    home = path.join(tempRoot, 'home');
    configHome = path.join(tempRoot, 'config');
    backupRoot = path.join(tempRoot, 'userData', 'browser-relay', 'native-host-backups');
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('Windows 优先安装随包可执行启动器并写入启动配置', async () => {
    await createSource(sourceDir, 'console.log("host");\n');
    await createWindowsLauncher(sourceDir, 'x64');
    const registry = createRegistry();

    const result = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'win32',
      arch: 'x64',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      registry,
    });

    expect(result.ok).toBe(true);
    expect(result.launcherKind).toBe('exe');
    expect(result.warnings).toBeUndefined();
    const manifest = JSON.parse(
      await readFile(path.join(installDir, 'com.yuna.browser_relay.chrome.json'), 'utf8'),
    ) as { path?: string };
    expect(manifest.path).toBe(path.join(installDir, 'yuna-browser-relay-host.exe'));
    const config = await readLauncherConfig(installDir);
    expect(config.node).toBe('C:\\Program Files\\Yuna\\Yuna.exe');
    expect(config.runAsNode).toBe('1');
    expect(registry.writes).toHaveLength(2);
  });

  it('Windows 缺少可执行启动器时回退 cmd 并给出兼容性警告', async () => {
    await createSource(sourceDir, 'console.log("host");\n');
    const registry = createRegistry();

    const result = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      registry,
    });

    expect(result.ok).toBe(true);
    expect(result.launcherKind).toBe('cmd');
    expect(result.warnings?.[0]).toMatch(/可执行文件/);
    const manifest = JSON.parse(
      await readFile(path.join(installDir, 'com.yuna.browser_relay.chrome.json'), 'utf8'),
    ) as { path?: string };
    expect(manifest.path).toBe(path.join(installDir, 'yuna-browser-relay-host.cmd'));
  });

  it('POSIX 启动器写入 Node 运行参数与脚本路径', async () => {
    await createSource(sourceDir, 'console.log("host");\n');
    const result = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });

    expect(result.launcherKind).toBe('sh');
    const launcher = await readFile(path.join(installDir, 'yuna-browser-relay-host'), 'utf8');
    expect(launcher).toContain('ELECTRON_RUN_AS_NODE=1');
    expect(launcher).toContain('exec \'/usr/bin/node\'');
    expect(launcher).toContain(path.join(installDir, 'host.mjs'));
  });

  it('升级只刷新已注册浏览器并保留备份', async () => {
    await createSource(sourceDir, 'console.log("old");\n');
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });

    const nextSource = path.join(tempRoot, 'next');
    await createSource(nextSource, 'console.log("new");\n');
    const result = await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      firefoxExtensionIds: ['relay@yuna.local'],
      sourceDir: nextSource,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
      backupRoot,
    });

    expect(result.ok).toBe(true);
    expect(result.upgraded.sort()).toEqual(['chrome', 'edge']);
    expect(await readFile(path.join(installDir, 'host.mjs'), 'utf8')).toContain('new');
    const chromeManifest = JSON.parse(
      await readFile(path.join(configHome, 'google-chrome/NativeMessagingHosts/com.yuna.browser_relay.chrome.json'), 'utf8'),
    ) as { allowed_origins?: string[] };
    expect(chromeManifest.allowed_origins).toEqual([`chrome-extension://${'b'.repeat(32)}/`]);
    await expect(
      readFile(
        path.join(home, '.mozilla/native-messaging-hosts/com.yuna.browser_relay.firefox.json'),
        'utf8',
      ),
    ).rejects.toThrow();
    expect((await listRelayNativeHostBackups(backupRoot)).length).toBe(1);
  });

  it('升级注册失败时自动恢复上一份安装', async () => {
    await createSource(sourceDir, 'console.log("old");\n');
    const registry = createRegistry();
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      registry,
    });

    const nextSource = path.join(tempRoot, 'next');
    await createSource(nextSource, 'console.log("new");\n');
    const failing = createRegistry({ failWrite: true });
    const result = await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      sourceDir: nextSource,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      backupRoot,
      registry: failing,
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('registry-write-failed');
    expect(await readFile(path.join(installDir, 'host.mjs'), 'utf8')).toContain('old');
    const manifest = JSON.parse(
      await readFile(path.join(installDir, 'com.yuna.browser_relay.chrome.json'), 'utf8'),
    ) as { allowed_origins?: string[] };
    expect(manifest.allowed_origins).toEqual([`chrome-extension://${'a'.repeat(32)}/`]);
  });

  it('回滚到最近备份并重新注册清单', async () => {
    await createSource(sourceDir, 'console.log("old");\n');
    const registry = createRegistry();
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      registry,
    });
    await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      sourceDir: await createSource(path.join(tempRoot, 'next'), 'console.log("new");\n'),
      installDir,
      home,
      configHome,
      platform: 'win32',
      executablePath: 'C:\\Program Files\\Yuna\\Yuna.exe',
      backupRoot,
      registry,
    });

    const restoredRegistry = createRegistry();
    const result = await rollbackRelayNativeHost({
      installDir,
      home,
      configHome,
      platform: 'win32',
      backupRoot,
      registry: restoredRegistry,
    });

    expect(result.ok).toBe(true);
    expect(result.restored.sort()).toEqual(['chrome', 'edge']);
    expect(result.restoredFrom).toBeTruthy();
    expect(await readFile(path.join(installDir, 'host.mjs'), 'utf8')).toContain('old');
    expect(restoredRegistry.writes).toHaveLength(2);
  });

  it('非 Windows 回滚同时恢复安装目录外的清单', async () => {
    await createSource(sourceDir, 'console.log("old");\n');
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });
    await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      sourceDir: await createSource(path.join(tempRoot, 'next'), 'console.log("new");\n'),
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
      backupRoot,
    });

    const result = await rollbackRelayNativeHost({
      installDir,
      home,
      configHome,
      platform: 'linux',
      backupRoot,
    });

    expect(result.ok).toBe(true);
    expect(result.restored.sort()).toEqual(['chrome', 'edge']);
    const manifest = JSON.parse(
      await readFile(
        path.join(configHome, 'google-chrome/NativeMessagingHosts/com.yuna.browser_relay.chrome.json'),
        'utf8',
      ),
    ) as { allowed_origins?: string[] };
    expect(manifest.allowed_origins).toEqual([`chrome-extension://${'a'.repeat(32)}/`]);
  });

  it('没有备份时回滚返回明确失败', async () => {
    const result = await rollbackRelayNativeHost({
      installDir,
      home,
      configHome,
      platform: 'linux',
      backupRoot,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('no-backup');
  });

  it('卸载默认保留备份，显式要求时一并清理', async () => {
    await createSource(sourceDir, 'console.log("old");\n');
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });
    await upgradeRelayNativeHost({
      chromiumExtensionIds: ['b'.repeat(32)],
      sourceDir: await createSource(path.join(tempRoot, 'next'), 'console.log("new");\n'),
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
      backupRoot,
    });
    expect((await listRelayNativeHostBackups(backupRoot)).length).toBe(1);

    await uninstallRelayNativeHost({ installDir, home, configHome, platform: 'linux' });
    expect((await listRelayNativeHostBackups(backupRoot)).length).toBe(1);

    await uninstallRelayNativeHost({
      installDir,
      home,
      configHome,
      platform: 'linux',
      backupRoot,
      removeBackups: true,
    });
    expect((await listRelayNativeHostBackups(backupRoot)).length).toBe(0);
  });
});
