/**
 * @jest-environment node
 */
// info Browser Relay v2 原生主机测试：清单生成、扩展标识、发现文件与脚本安装

import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildRelayNativeHostManifest,
  extensionIdForPath,
  installRelayNativeHost,
  readRelayDiscovery,
  resolveRelayDiscoveryPath,
  resolveRelayNativeHostManifestPaths,
  unpackedExtensionId,
  uninstallRelayNativeHost,
  writeRelayDiscovery,
} from '../nativeHost';

const requireFromHere = createRequire(__filename);

/** 原生主机核心脚本导出 */
interface HostCore {
  createFrameDecoder(options: { maxBytes: number }): { push(chunk: Buffer): unknown[] };
  encodeFrame(value: unknown): Buffer;
  lineFrames(line: string, chunkId: number): { t: string; data?: string }[];
  discoveryFileCandidates(options: {
    env: NodeJS.ProcessEnv;
    platform: string;
    home: string;
  }): string[];
  validateDiscovery(value: unknown, now: number): unknown;
  relayWebSocketUrl(info: { port: number; token: string }): string;
}

/** 读取资源中的原生主机核心 */
function loadHostCore(): HostCore {
  return requireFromHere(
    path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      '..',
      '..',
      '..',
      '..',
      'resources',
      'browser-relay',
      'native-host',
      'host-core.js',
    ),
  ) as HostCore;
}

describe('Browser Relay v2 原生主机', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-native-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('生成 Chromium 与 Firefox 清单', () => {
    const chromium = buildRelayNativeHostManifest({
      browser: 'chrome',
      launcherPath: '/tmp/host',
      extensionIds: ['a'.repeat(32)],
    });
    expect(chromium.name).toBe('com.yuna.browser_relay');
    expect(chromium.allowed_origins).toEqual([`chrome-extension://${'a'.repeat(32)}/`]);

    const firefox = buildRelayNativeHostManifest({
      browser: 'firefox',
      launcherPath: '/tmp/host',
      extensionIds: ['relay@yuna.local'],
    });
    expect(firefox.allowed_extensions).toEqual(['relay@yuna.local']);
  });

  it('扩展标识由绝对路径稳定计算', async () => {
    const dir = path.join(tempRoot, 'extension');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'manifest.json'), '{}\n', 'utf8');

    const id = await unpackedExtensionId(dir, 'linux');
    expect(id).toMatch(/^[a-p]{32}$/);
    expect(id).toBe(extensionIdForPath(path.resolve(dir), 'linux'));
    expect(await unpackedExtensionId(path.join(tempRoot, 'missing'), 'linux')).toBeNull();
  });

  it('按平台解析清单路径', () => {
    const input = {
      installDir: '/install',
      home: '/home/user',
      configHome: '/home/user/.config',
    };
    expect(
      resolveRelayNativeHostManifestPaths({ ...input, platform: 'win32' }).chrome,
    ).toBe(path.join('/install', 'com.yuna.browser_relay.chrome.json'));
    expect(
      resolveRelayNativeHostManifestPaths({ ...input, platform: 'darwin' }).chrome,
    ).toBe(
      path.join(
        '/home/user',
        'Library/Application Support/Google/Chrome/NativeMessagingHosts',
        'com.yuna.browser_relay.chrome.json',
      ),
    );
    expect(
      resolveRelayNativeHostManifestPaths({ ...input, platform: 'linux' }).edge,
    ).toBe(path.join('/home/user/.config', 'microsoft-edge/NativeMessagingHosts', 'com.yuna.browser_relay.edge.json'));
  });

  it('发现文件写入后可读，进程不存活或过期时拒绝', async () => {
    const targetPath = resolveRelayDiscoveryPath(tempRoot);
    await writeRelayDiscovery({
      targetPath,
      port: 9224,
      token: 'token-1234567890',
      pid: process.pid,
      now: () => 1000,
    });
    const live = await readRelayDiscovery({ targetPath, now: () => 2000 });
    expect(live.ok).toBe(true);
    expect(live.info?.port).toBe(9224);

    const expired = await readRelayDiscovery({ targetPath, now: () => 10_000, maxAgeMs: 1000 });
    expect(expired.ok).toBe(false);
    expect(expired.reason).toBe('discovery-expired');

    const dead = await readRelayDiscovery({
      targetPath,
      now: () => 2000,
      isProcessAlive: () => false,
    });
    expect(dead.ok).toBe(false);
    expect(dead.reason).toBe('discovery-owner-gone');
  });

  it('安装与卸载原生主机脚本和清单', async () => {
    const sourceDir = path.join(tempRoot, 'source');
    const installDir = path.join(tempRoot, 'install');
    const home = path.join(tempRoot, 'home');
    const configHome = path.join(tempRoot, 'config');
    await mkdir(sourceDir, { recursive: true });
    await writeFile(path.join(sourceDir, 'host.mjs'), 'console.log("host")\n', 'utf8');
    await writeFile(path.join(sourceDir, 'host-core.js'), 'module.exports = {}\n', 'utf8');

    const result = await installRelayNativeHost({
      chromiumExtensionIds: ['a'.repeat(32)],
      firefoxExtensionIds: ['relay@yuna.local'],
      sourceDir,
      installDir,
      home,
      configHome,
      platform: 'linux',
      executablePath: '/usr/bin/node',
    });

    expect(result.ok).toBe(true);
    expect(result.installed.sort()).toEqual(['chrome', 'edge', 'firefox']);
    const chromeManifest = JSON.parse(
      await readFile(path.join(configHome, 'google-chrome/NativeMessagingHosts/com.yuna.browser_relay.chrome.json'), 'utf8'),
    ) as { name?: string };
    expect(chromeManifest.name).toBe('com.yuna.browser_relay');
    const firefoxManifest = JSON.parse(
      await readFile(path.join(home, '.mozilla/native-messaging-hosts/com.yuna.browser_relay.firefox.json'), 'utf8'),
    ) as { allowed_extensions?: string[] };
    expect(firefoxManifest.allowed_extensions).toEqual(['relay@yuna.local']);

    const removed = await uninstallRelayNativeHost({ installDir, home, configHome, platform: 'linux' });
    expect(removed.ok).toBe(true);
    expect(removed.removed.sort()).toEqual(['chrome', 'edge', 'firefox']);
  });

  it('主机核心可解析帧、拆分长行并构造 relay 地址', () => {
    const core = loadHostCore();
    const first = core.encodeFrame({ t: 'linked' });
    const decoder = core.createFrameDecoder({ maxBytes: 1024 });
    expect(decoder.push(first.subarray(0, 3))).toEqual([]);
    expect(decoder.push(first.subarray(3))).toEqual([{ t: 'linked' }]);

    const small = core.lineFrames('{"t":"hello"}', 1);
    expect(small).toEqual([{ t: 'relay', line: '{"t":"hello"}' }]);
    const large = core.lineFrames('y'.repeat(1_200_000), 2);
    expect(large.length).toBeGreaterThan(1);
    expect(large.every((frame) => frame.t === 'chunk')).toBe(true);

    const candidates = core.discoveryFileCandidates({
      env: { YUNA_USER_DATA_DIR: 'C:\\data' },
      platform: 'win32',
      home: 'C:\\Users\\demo',
    });
    expect(candidates[0]).toBe(path.join('C:\\data', 'browser-relay', 'relay-endpoint.json'));
    expect(
      core.relayWebSocketUrl({ port: 1234, token: 'a b' }),
    ).toBe('ws://127.0.0.1:1234/ext?token=a%20b');
  });
});
