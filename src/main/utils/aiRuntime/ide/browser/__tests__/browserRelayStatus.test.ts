/**
 * @jest-environment node
 */
// info Relay 状态快照测试：relay 与扩展版本不一致时给出可读提示字段

import os from 'node:os';
import path from 'node:path';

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

import { readBrowserRelayStatus } from '../browserRelayCore';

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
