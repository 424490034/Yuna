/**
 * @jest-environment node
 */
// info Yuna Browser Relay 安装测试：扩展写入独立目录并用引擎版本盖章
import { readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const userDataDir = path.join(os.tmpdir(), `yuna-relay-test-${process.pid}`);

/** 引擎版本与构建打包清单同口径，避免断言随版本升级漂移 */
function readEngineVersionFixture(): string {
  const manifestPath = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    'build',
    'ide-tool-poc',
    'package.json',
  );
  const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  return parsed.dependencies?.['@oh-my-pi/pi-coding-agent'] ?? '';
}

/** 当前打包清单中的引擎版本 */
const ENGINE_VERSION = readEngineVersionFixture();

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => userDataDir,
  },
  shell: {
    openPath: jest.fn(async () => ''),
  },
}));

import {
  installBrowserRelayExtension,
  resolveBrowserRelayExtensionDir,
} from '../browserRelayCore';
import { ensureBrowserRelayExtensionUpgrade } from '../browserRelayUpgradeAssembly';

/** 构造 fetch 替身 */
function mockFetchBody(body: unknown, status = 200): void {
  global.fetch = jest.fn(async () => ({
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

/** 构造无响应 fetch 替身 */
function mockFetchUnreachable(): void {
  global.fetch = jest.fn(async () => {
    throw new Error('connect ECONNREFUSED');
  }) as unknown as typeof fetch;
}

/** 读取安装后的背景脚本 */
async function readInstalledBackground(): Promise<string> {
  return readFile(path.join(resolveBrowserRelayExtensionDir(), 'src', 'background.js'), 'utf8');
}

/** 将安装文件改写为旧版本 */
async function downgradeInstalledFiles(version: string): Promise<void> {
  const dir = resolveBrowserRelayExtensionDir();
  const background = await readFile(path.join(dir, 'src', 'background.js'), 'utf8');
  await writeFile(
    path.join(dir, 'src', 'background.js'),
    background.replace(/^const OMP_INSTALL_VERSION = .*;$/m, `const OMP_INSTALL_VERSION = ${JSON.stringify(version)};`),
    'utf8',
  );
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
    version_name?: string;
  };
  manifest.version_name = version;
  await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, '\t')}\n`, 'utf8');
}

describe('browserRelayCore 扩展安装', () => {
  const originalFetch = global.fetch;

  afterEach(async () => {
    global.fetch = originalFetch;
    await rm(userDataDir, { recursive: true, force: true });
  });

  it('写入 Yuna 扩展目录并盖章引擎版本', async () => {
    const dir = await installBrowserRelayExtension(ENGINE_VERSION);
    expect(dir).toBe(resolveBrowserRelayExtensionDir());

    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
      name?: string;
      version_name?: string;
      icons?: Record<string, string>;
    };
    expect(manifest.name).toBe('Yuna 浏览器扩展');
    expect(manifest.version_name).toBe(ENGINE_VERSION);
    expect(manifest.icons?.['128']).toBe('icons/128.png');

    const icon = await readFile(path.join(dir, 'icons', '128.png'));
    expect(icon.length).toBeGreaterThan(0);

    const background = await readFile(path.join(dir, 'src', 'background.js'), 'utf8');
    expect(background.startsWith(`const OMP_INSTALL_VERSION = ${JSON.stringify(ENGINE_VERSION)};`)).toBe(true);
  });

  it('引擎版本缺失时拒绝安装', async () => {
    await expect(installBrowserRelayExtension('')).rejects.toThrow(/引擎版本/);
  });

  it('下载中心准备 Firefox 清单后重写仍保持 Firefox 变体', async () => {
    const dir = await installBrowserRelayExtension(ENGINE_VERSION);
    const firefox = JSON.parse(
      await readFile(
        path.join(process.cwd(), 'resources', 'download-extension', 'manifest.firefox.json'),
        'utf8',
      ),
    ) as { browser_specific_settings?: { gecko?: { id?: string } } };
    await writeFile(
      path.join(dir, 'manifest.json'),
      `${JSON.stringify(firefox, null, '\t')}\n`,
      'utf8',
    );

    await installBrowserRelayExtension(ENGINE_VERSION);

    const manifest = JSON.parse(
      await readFile(path.join(dir, 'manifest.json'), 'utf8'),
    ) as {
      version_name?: string;
      browser_specific_settings?: { gecko?: { id?: string } };
    };
    expect(manifest.browser_specific_settings?.gecko?.id).toBe('download-bridge@yuna.local');
    expect(manifest.version_name).toBe(ENGINE_VERSION);
  });

  it('安装文件落后且无扩展连接时由应用侧原地改写', async () => {
    await installBrowserRelayExtension(ENGINE_VERSION);
    await downgradeInstalledFiles('18.18.8');
    mockFetchUnreachable();

    const result = await ensureBrowserRelayExtensionUpgrade(ENGINE_VERSION);

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(await readInstalledBackground()).toContain(
      `const OMP_INSTALL_VERSION = ${JSON.stringify(ENGINE_VERSION)};`,
    );
  });

  it('扩展在线且文件落后时由应用侧写盘并请求重载（不再交给引擎原地改写）', async () => {
    await installBrowserRelayExtension(ENGINE_VERSION);
    await downgradeInstalledFiles('18.18.8');
    mockFetchBody({
      ompRelayVersion: ENGINE_VERSION,
      ompExtensionVersion: '18.18.8',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '1',
    });

    const result = await ensureBrowserRelayExtensionUpgrade(ENGINE_VERSION);

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(await readInstalledBackground()).toContain(
      `const OMP_INSTALL_VERSION = ${JSON.stringify(ENGINE_VERSION)};`,
    );
  });

  it('扩展低于自更新最低版本时由应用侧改写并请求重载', async () => {
    await installBrowserRelayExtension(ENGINE_VERSION);
    await downgradeInstalledFiles('18.12.0');
    mockFetchBody({
      ompRelayVersion: ENGINE_VERSION,
      ompExtensionVersion: '18.12.0',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '1',
    });

    const result = await ensureBrowserRelayExtensionUpgrade(ENGINE_VERSION);

    expect(result).toMatchObject({ action: 'upgrade', wrote: true });
    expect(await readInstalledBackground()).toContain(
      `const OMP_INSTALL_VERSION = ${JSON.stringify(ENGINE_VERSION)};`,
    );
  });

  it('检测到品牌被改写时在扩展重载后恢复 Yuna 品牌', async () => {
    await installBrowserRelayExtension(ENGINE_VERSION);
    const dir = resolveBrowserRelayExtensionDir();
    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
      name?: string;
    };
    manifest.name = 'OMP Browser Relay';
    await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, '\t')}\n`, 'utf8');
    mockFetchBody({
      ompRelayVersion: ENGINE_VERSION,
      ompExtensionVersion: ENGINE_VERSION,
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '1',
    });

    const result = await ensureBrowserRelayExtensionUpgrade(ENGINE_VERSION);

    expect(result).toMatchObject({ action: 'none', reason: 'branding-restored', wrote: true });
    const restored = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
      name?: string;
    };
    expect(restored.name).toBe('Yuna 浏览器扩展');
  });

  it('并发安装扩展时串行写入，不因目录竞争失败且安装结果完整', async () => {
    // info 设置页与 IDE 桥可能同时触发 ensure：多个安装流程并发写同一 directory 时不能互相踩踏
    const dirs = await Promise.all(
      Array.from({ length: 4 }, () => installBrowserRelayExtension(ENGINE_VERSION)),
    );

    expect(dirs.every((dir) => dir === resolveBrowserRelayExtensionDir())).toBe(true);
    const manifest = JSON.parse(
      await readFile(path.join(resolveBrowserRelayExtensionDir(), 'manifest.json'), 'utf8'),
    ) as { version_name?: string };
    expect(manifest.version_name).toBe(ENGINE_VERSION);
    expect(await readInstalledBackground()).toContain(
      `const OMP_INSTALL_VERSION = ${JSON.stringify(ENGINE_VERSION)};`,
    );
  });
});


