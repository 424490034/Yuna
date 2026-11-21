/**
 * @jest-environment node
 */
// info Browser Relay v2 安装测试：side panel 写盘、版本戳、备份回滚与旧 popup 识别

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildMigrationNotice,
  installV2Extension,
  listV2ExtensionBackups,
  readInstalledV2Extension,
  readLegacyPopupInstall,
  resolveV2ExtensionPaths,
  rollbackV2Extension,
} from '../install';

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

  it('没有备份时回滚返回明确失败', async () => {
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(path.join(tempRoot, 'userData'));
    const result = await rollbackV2Extension({ targetDir, backupRoot });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/备份/);
  });

  it('识别旧 popup 安装并给出迁移提示', async () => {
    const legacyDir = path.join(tempRoot, 'legacy');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(
      path.join(legacyDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: '旧扩展', action: { default_popup: 'popup.html' } }),
      'utf8',
    );
    const legacy = await readLegacyPopupInstall(legacyDir);
    expect(legacy.installed).toBe(true);

    const notice = await buildMigrationNotice({
      legacyDir,
      targetDir: path.join(tempRoot, 'v2'),
      sidePanelInstalled: false,
    });
    expect(notice.required).toBe(true);
    expect(notice.level).toBe('warning');
  });
});
