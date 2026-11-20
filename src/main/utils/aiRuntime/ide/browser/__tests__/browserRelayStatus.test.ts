/**
 * @jest-environment node
 */
// info Relay 状态快照测试：relay 与扩展版本不一致时给出可读提示字段

import os from 'node:os';
import path from 'node:path';
import { readFile, rm, writeFile } from 'node:fs/promises';

const mockUserDataDir = path.join(os.tmpdir(), `yuna-relay-status-${process.pid}`);

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => mockUserDataDir,
  },
  shell: {
    openPath: jest.fn(async () => ''),
  },
}));

jest.mock('../browserRelayBrowser', () => ({
  detectDefaultBrowser: jest.fn(async () => ({
    kind: 'chrome',
    label: 'Google Chrome',
    extensionsUrl: 'chrome://extensions/',
  })),
}));

import {
  installBrowserRelayExtension,
  readBrowserRelayStatus,
  resolveBrowserRelayExtensionDir,
} from '../browserRelayCore';

/** 构造 fetch 替身 */
function mockFetchBody(body: unknown, status = 200): void {
  const fetchMock = jest.fn(async () => ({
    status,
    json: async () => body,
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
}

describe('readBrowserRelayStatus', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });
  it('relay 与扩展版本不一致时标记需重载', async () => {
    mockFetchBody({
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.8',
    });
    const status = await readBrowserRelayStatus('18.18.9');
    expect(status.service).toMatchObject({
      running: true,
      connected: true,
      versionMismatch: true,
      extensionNeedsReload: true,
      relayVersion: '18.18.9',
      extensionVersion: '18.18.8',
    });
    expect(status.extension.needsUpdate).toBe(true);
  });

  it('版本一致时不提示重载', async () => {
    mockFetchBody({
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.9',
    });
    const status = await readBrowserRelayStatus('18.18.9');
    expect(status.service).toMatchObject({
      running: true,
      connected: true,
      versionMismatch: false,
      extensionNeedsReload: false,
    });
  });
});
describe('readBrowserRelayStatus 陈旧空白标签', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('统计 relay 标签中的陈旧空白页并输出日志', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/json/list')) {
        return {
          status: 200,
          json: async () => [
            { id: 'blank-1', type: 'page', url: 'about:blank' },
            { id: 'live-1', type: 'page', url: 'https://example.com/' },
          ],
        };
      }
      return {
        status: 200,
        json: async () => ({
          ompRelayVersion: '18.18.9',
          ompExtensionVersion: '18.18.9',
        }),
      };
    }) as unknown as typeof fetch;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const status = await readBrowserRelayStatus('18.18.9');

    expect(status.service).toMatchObject({
      tabCount: 2,
      staleBlankTabCount: 1,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stale blank'));
    warn.mockRestore();
  });
});

describe('readBrowserRelayStatus 版本来源与协议', () => {
  const originalFetch = global.fetch;

  afterEach(async () => {
    global.fetch = originalFetch;
    await rm(mockUserDataDir, { recursive: true, force: true });
  });

  it('脚本版本戳优先于清单版本', async () => {
    await installBrowserRelayExtension('18.18.9');
    const dir = resolveBrowserRelayExtensionDir();
    const manifestPath = path.join(dir, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { version_name?: string };
    manifest.version_name = '99.0.0';
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, '\t')}\n`, 'utf8');
    mockFetchBody({
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.9',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '1',
    });

    const status = await readBrowserRelayStatus('18.18.9');

    expect(status.extension).toMatchObject({
      installed: true,
      version: '18.18.9',
      scriptVersion: '18.18.9',
      manifestVersion: '99.0.0',
      needsUpdate: false,
    });
  });

  it('未显式传入引擎版本时用 relay 上报版本兜底', async () => {
    await installBrowserRelayExtension('18.18.9');
    mockFetchBody({
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.8',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '1',
    });

    const status = await readBrowserRelayStatus();

    expect(status.engineVersion).toBe('18.18.9');
    expect(status.service.versionMismatch).toBe(true);
    expect(status.upgrade).toMatchObject({ action: 'reload', reason: 'extension-running-older' });
  });

  it('扩展协议不兼容时标记需重新安装', async () => {
    await installBrowserRelayExtension('18.18.9');
    mockFetchBody({
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.9',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: '0',
    });

    const status = await readBrowserRelayStatus('18.18.9');

    expect(status.service.protocolCompatible).toBe(false);
    expect(status.upgrade).toMatchObject({ action: 'reinstall', reason: 'extension-protocol-incompatible' });
    expect(status.extension.needsUpdate).toBe(true);
  });
});
