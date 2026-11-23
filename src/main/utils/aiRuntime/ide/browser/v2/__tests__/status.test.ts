/**
 * @jest-environment node
 */
// info Browser Relay v2 状态测试：side panel、原生主机、发现端点与旧扩展迁移的组合判定

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { installV2Extension, resolveV2ExtensionPaths } from '../install';
import { installRelayNativeHost, resolveRelayDiscoveryPath, writeRelayDiscovery } from '../nativeHost';
import { readBrowserRelayV2Status } from '../status';

/** 创建 side panel 源 */
async function createSource(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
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
    }),
    'utf8',
  );
  await writeFile(path.join(dir, 'background.js'), 'console.log(1);\n', 'utf8');
  return dir;
}

describe('Browser Relay v2 状态', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-relay-status-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('side panel、原生主机与发现端点齐全时选择原生通道', async () => {
    const userDataDir = path.join(tempRoot, 'userData');
    const home = path.join(tempRoot, 'home');
    const configHome = path.join(tempRoot, 'config');
    const sharedDir = path.join(tempRoot, 'shared');
    const sourceDir = await createSource(path.join(tempRoot, 'source'));
    const { targetDir, backupRoot } = resolveV2ExtensionPaths(userDataDir);
    await installV2Extension({
      sourceDir,
      targetDir,
      backupRoot,
      engineVersion: '19.1.0',
    });
    const hostSource = path.join(tempRoot, 'host-source');
    await mkdir(hostSource, { recursive: true });
    await writeFile(path.join(hostSource, 'host.mjs'), 'console.log(1)\n', 'utf8');
    await writeFile(path.join(hostSource, 'host-core.js'), 'module.exports = {}\n', 'utf8');
    const host = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      sourceDir: hostSource,
      installDir: path.join(userDataDir, 'browser-relay', 'native-host'),
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });
    expect(host.ok).toBe(true);
    await mkdir(sharedDir, { recursive: true });
    await writeRelayDiscovery({
      targetPath: resolveRelayDiscoveryPath(sharedDir),
      port: 9224,
      token: 'token-1234567890',
      pid: process.pid,
    });

    const status = await readBrowserRelayV2Status({
      userDataDir,
      legacyDir: path.join(tempRoot, 'legacy'),
      sharedDir,
      platform: 'linux',
      home,
      configHome,
    });
    expect(status.sidePanelInstalled).toBe(true);
    expect(status.manifestValid).toBe(true);
    expect(status.nativeHostInstalled).toBe(true);
    expect(status.discoveryAvailable).toBe(true);
    expect(status.transport).toBe('native');
    expect(status.rollbackAvailable).toBe(false);
  });

  it('发现端点缺失且旧扩展存在时保留回退并提示迁移', async () => {
    const userDataDir = path.join(tempRoot, 'userData');
    const legacyDir = path.join(tempRoot, 'legacy');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(
      path.join(legacyDir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: '旧扩展', action: { default_popup: 'popup.html' } }),
      'utf8',
    );

    const status = await readBrowserRelayV2Status({
      userDataDir,
      legacyDir,
      sharedDir: path.join(tempRoot, 'empty-shared'),
      platform: 'linux',
      home: path.join(tempRoot, 'home'),
      configHome: path.join(tempRoot, 'config'),
    });
    expect(status.sidePanelInstalled).toBe(false);
    expect(status.transport).toBe('legacy-websocket');
    expect(status.legacyFallback).toBe(true);
    expect(status.legacyMigration?.required).toBe(true);
    expect(status.legacyMigration?.level).toBe('warning');
  });
});
