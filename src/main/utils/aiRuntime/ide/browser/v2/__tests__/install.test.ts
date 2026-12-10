/**
 * @jest-environment node
 */
// info Browser Relay v2 安装测试：side panel 写盘、版本戳、备份回滚与旧 popup 识别

import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildMigrationNotice,
  installV2Extension,
  listV2ExtensionBackups,
  purgeNonLoadableExtensionEntries,
  readInstalledV2Extension,
  readLegacyPopupInstall,
  resolveV2ExtensionPaths,
  rollbackV2BrowserRelay,
  rollbackV2Extension,
  upgradeV2BrowserRelay,
} from '../install';

/** 判断文件或目录是否存在 */
async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}
import { installRelayNativeHost } from '../nativeHost';

/** side panel 清单 */
function sidePanelManifest(): Record<string, unknown> {
  return {
    manifest_version: 3,
    name: 'Yuna 浏览器中继',
    version: '2.0.0',
    permissions: [
      'debugger',
      'tabs',
      'storage',
      'scripting',
      'sidePanel',
      'nativeMessaging',
      'alarms',
      'downloads',
    ],
    host_permissions: ['<all_urls>'],
    background: { service_worker: 'background.js' },
    side_panel: { default_path: 'panel.html' },
  };
}

/** 创建扩展源目录 */
async function createSource(root: string, manifest: Record<string, unknown>): Promise<string> {
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, 'manifest.json'), `${JSON.stringify(manifest)}\n`, 'utf8');
  await writeFile(path.join(root, 'background.js'), 'console.log("relay");\n', 'utf8');
  await writeFile(path.join(root, 'panel.html'), '<!doctype html><html></html>\n', 'utf8');
  return root;
}

/** 创建原生主机源目录 */
async function createNativeHostSource(root: string, script: string): Promise<string> {
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, 'host.mjs'), script, 'utf8');
  await writeFile(path.join(root, 'host-core.js'), 'module.exports = {};\n', 'utf8');
  return root;
}

describe('Browser Relay v2 安装', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-relay-v2-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('写入 side panel 扩展、版本戳与安装信息', async () => {
    const sourceDir = await createSource(path.join(tempRoot, 'source'), sidePanelManifest());
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));

    const result = await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
      build: 'build-1',
    });

    expect(result.ok).toBe(true);
    expect(result.version).toBe('19.1.0');
    expect(result.build).toBe('build-1');
    expect(result.validation?.valid).toBe(true);

    const manifest = JSON.parse(await readFile(path.join(targetDir, 'manifest.json'), 'utf8')) as {
      version_name?: string;
      side_panel?: { default_path?: string };
    };
    expect(manifest.version_name).toBe('19.1.0');
    expect(manifest.side_panel?.default_path).toBe('panel.html');

    const background = await readFile(path.join(targetDir, 'background.js'), 'utf8');
    expect(background.startsWith('const OMP_INSTALL_VERSION = "19.1.0";')).toBe(true);
    expect(background).toContain('const OMP_INSTALL_BUILD = "build-1";');

    const installed = await readInstalledV2Extension(targetDir);
    expect(installed.installed).toBe(true);
    expect(installed.version).toBe('19.1.0');
    expect(installed.installedAt).toBeGreaterThan(0);
  });

  it('重复安装生成备份并可回滚到上一版本', async () => {
    const sourceDir = await createSource(path.join(tempRoot, 'source'), sidePanelManifest());
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));

    const first = await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
      build: 'build-1',
    });
    expect(first.ok).toBe(true);

    const second = await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.2.0',
      build: 'build-2',
    });
    expect(second.ok).toBe(true);
    expect(second.version).toBe('19.2.0');
    expect(second.backupDir).toBeTruthy();
    expect((await listV2ExtensionBackups(backupRoot)).length).toBe(1);

    const rollback = await rollbackV2Extension({ targetDir, backupRoot });
    expect(rollback.ok).toBe(true);
    expect(rollback.version).toBe('19.1.0');
    expect(rollback.restoredFrom).toBeTruthy();
  });

  it('拒绝安装旧 popup 源清单', async () => {
    const legacy = { ...sidePanelManifest(), action: { default_popup: 'popup.html' } };
    delete (legacy as Record<string, unknown>).side_panel;
    const sourceDir = await createSource(path.join(tempRoot, 'source'), legacy);
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));

    const result = await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/side panel/);
  });

  it('安装时过滤下划线保留目录与测试文件，保留 _locales', async () => {
    const sourceDir = await createSource(path.join(tempRoot, 'source'), sidePanelManifest());
    await mkdir(path.join(sourceDir, '__tests__'), { recursive: true });
    await writeFile(path.join(sourceDir, '__tests__', 'overlayHost.test.ts'), 'test\n', 'utf8');
    await mkdir(path.join(sourceDir, 'worker'), { recursive: true });
    await writeFile(path.join(sourceDir, 'worker', 'unit.test.js'), 'test\n', 'utf8');
    await mkdir(path.join(sourceDir, '_locales', 'en'), { recursive: true });
    await writeFile(path.join(sourceDir, '_locales', 'en', 'messages.json'), '{}\n', 'utf8');
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));

    const result = await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });

    expect(result.ok).toBe(true);
    expect(await exists(path.join(targetDir, '__tests__'))).toBe(false);
    expect(await exists(path.join(targetDir, 'worker', 'unit.test.js'))).toBe(false);
    expect(await exists(path.join(targetDir, '_locales', 'en', 'messages.json'))).toBe(true);
  });

  it('清除已安装扩展中浏览器拒绝加载的残留条目', async () => {
    const targetDir = path.join(tempRoot, 'userData', 'browser-relay', 'extension');
    await mkdir(path.join(targetDir, '__tests__'), { recursive: true });
    await writeFile(path.join(targetDir, '__tests__', 'overlayHost.test.ts'), 'test\n', 'utf8');
    await writeFile(path.join(targetDir, 'background.js'), 'console.log("relay");\n', 'utf8');

    const removed = await purgeNonLoadableExtensionEntries(targetDir);

    expect(removed).toEqual(['__tests__']);
    expect(await exists(path.join(targetDir, '__tests__'))).toBe(false);
    expect(await exists(path.join(targetDir, 'background.js'))).toBe(true);
  });

  it('没有备份时回滚返回明确失败', async () => {
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));
    const result = await rollbackV2Extension({ targetDir, backupRoot });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/备份/);
  });

  it('识别旧 popup 安装，仅在侧边栏同时存在时给出迁移提示', async () => {
    const legacyDir = path.join(tempRoot, 'legacy');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(
      path.join(legacyDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: '旧扩展', action: { default_popup: 'popup.html' } }),
      'utf8',
    );
    const legacy = await readLegacyPopupInstall(legacyDir);
    expect(legacy.installed).toBe(true);

    const onlyLegacy = await buildMigrationNotice({
      legacyDir,
      targetDir: path.join(tempRoot, 'v2'),
      sidePanelInstalled: false,
    });
    expect(onlyLegacy.required).toBe(false);

    const coexisting = await buildMigrationNotice({
      legacyDir,
      targetDir: path.join(tempRoot, 'v2'),
      sidePanelInstalled: true,
    });
    expect(coexisting.required).toBe(true);
    expect(coexisting.level).toBe('warning');
  });

  it('组合升级同时更新扩展与原生主机', async () => {
    const userData = path.join(tempRoot, 'userData');
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(userData);
    const installDir = path.join(userData, 'browser-relay', 'native-host');
    const home = path.join(tempRoot, 'home');
    const configHome = path.join(tempRoot, 'config');
    const firstExtension = await createSource(
      path.join(tempRoot, 'ext-v1'),
      sidePanelManifest(),
    );
    const firstHost = await createNativeHostSource(path.join(tempRoot, 'host-v1'), 'old\n');
    await installV2Extension({
      sourceDir: firstExtension,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir: firstHost,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });

    const nextExtension = await createSource(
      path.join(tempRoot, 'ext-v2'),
      sidePanelManifest(),
    );
    const nextHost = await createNativeHostSource(path.join(tempRoot, 'host-v2'), 'new\n');
    const result = await upgradeV2BrowserRelay({
      extension: {
        sourceDir: nextExtension,
        targetDir,
        backupRoot,
        engineVersion: '19.2.0',
      },
      nativeHost: {
        chromiumExtensionIds: ['b'.repeat(32)],
        sourceDir: nextHost,
        installDir,
        home,
        configHome,
        platform: 'linux',
        executablePath: '/usr/bin/node',
        backupRoot: path.join(userData, 'browser-relay', 'native-host-backups'),
      },
    });

    expect(result.ok).toBe(true);
    expect(result.extension?.version).toBe('19.2.0');
    expect(result.nativeHost?.upgraded.sort()).toEqual(['chrome', 'edge']);
    expect(await readFile(path.join(installDir, 'host.mjs'), 'utf8')).toContain('new');
  });

  it('原生主机升级失败时回滚扩展', async () => {
    const userData = path.join(tempRoot, 'userData');
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(userData);
    const installDir = path.join(userData, 'browser-relay', 'native-host');
    const home = path.join(tempRoot, 'home');
    const configHome = path.join(tempRoot, 'config');
    await installV2Extension({
      sourceDir: await createSource(path.join(tempRoot, 'ext-v1'), sidePanelManifest()),
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir: await createNativeHostSource(path.join(tempRoot, 'host-v1'), 'old\n'),
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });

    const result = await upgradeV2BrowserRelay({
      extension: {
        sourceDir: await createSource(path.join(tempRoot, 'ext-v2'), sidePanelManifest()),
        targetDir,
        backupRoot,
        engineVersion: '19.2.0',
      },
      nativeHost: {
        chromiumExtensionIds: ['b'.repeat(32)],
        sourceDir: path.join(tempRoot, 'missing-host'),
        installDir,
        home,
        configHome,
        platform: 'linux',
        executablePath: '/usr/bin/node',
        backupRoot,
      },
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('native-host-upgrade-failed');
    const installed = await readInstalledV2Extension(targetDir);
    expect(installed.version).toBe('19.1.0');
  });

  it('组合回滚同时恢复扩展与原生主机', async () => {
    const userData = path.join(tempRoot, 'userData');
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(userData);
    const installDir = path.join(userData, 'browser-relay', 'native-host');
    const home = path.join(tempRoot, 'home');
    const configHome = path.join(tempRoot, 'config');
    const hostBackupRoot = path.join(userData, 'browser-relay', 'native-host-backups');
    await installV2Extension({
      sourceDir: await createSource(path.join(tempRoot, 'ext-v1'), sidePanelManifest()),
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });
    await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir: await createNativeHostSource(path.join(tempRoot, 'host-v1'), 'old\n'),
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });
    await upgradeV2BrowserRelay({
      extension: {
        sourceDir: await createSource(path.join(tempRoot, 'ext-v2'), sidePanelManifest()),
        targetDir,
        backupRoot,
        engineVersion: '19.2.0',
      },
      nativeHost: {
        chromiumExtensionIds: ['b'.repeat(32)],
        sourceDir: await createNativeHostSource(path.join(tempRoot, 'host-v2'), 'new\n'),
        installDir,
        home,
        configHome,
        platform: 'linux',
        executablePath: '/usr/bin/node',
        backupRoot: hostBackupRoot,
      },
    });

    const result = await rollbackV2BrowserRelay({
      extension: { targetDir, backupRoot },
      nativeHost: {
        installDir,
        home,
        configHome,
        platform: 'linux',
        backupRoot: hostBackupRoot,
      },
    });

    expect(result.ok).toBe(true);
    expect(result.extension.version).toBe('19.1.0');
    expect(result.nativeHost.restored.sort()).toEqual(['chrome', 'edge']);
    expect(await readFile(path.join(installDir, 'host.mjs'), 'utf8')).toContain('old');
  });
});
