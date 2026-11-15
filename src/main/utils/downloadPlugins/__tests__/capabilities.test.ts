import { performSandboxHttp } from '../sandbox/http';
import {
  createPluginCapabilities,
  createPluginCrypto,
} from '../capabilities';
import type { DownloadPluginCapabilityHost } from '../capabilities';
import type { DownloadPluginManifest } from '../types';

jest.mock('../sandbox/http', () => ({
  performSandboxHttp: jest.fn(),
}));

/** Build a manifest with the requested permissions */
const createManifest = (
  permissions: DownloadPluginManifest['permissions'],
): DownloadPluginManifest => ({
  id: 'builtin.http-test',
  name: 'http-test',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: true,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions,
  config: [],
});

/** Build a no-op capability host */
const createHost = (): DownloadPluginCapabilityHost => ({
  getConfig: () => ({}),
  getStorage: () => ({}),
  setStorageItem: jest.fn(),
  deleteStorageItem: jest.fn(),
  getMetadata: () => ({}),
  setMetadataItem: jest.fn(),
  deleteMetadataItem: jest.fn(),
  appendLog: jest.fn(),
  notify: jest.fn(),
  appInfo: {
    name: 'Yuna',
    version: '0.0.0',
    platform: 'win32',
    locale: 'zh-CN',
  },
});

describe('plugin http capability', () => {
  it('exposes guarded HTTP only when permitted', async () => {
    const mockedHttp = performSandboxHttp as jest.Mock;
    mockedHttp.mockResolvedValue({
      status: 200,
      headers: {},
      body: '<html></html>',
      truncated: false,
    });

    const allowed = createPluginCapabilities(
      createManifest(['http']),
      createHost(),
      'scope',
      false,
    );
    await allowed.http?.request({
      url: 'https://example.com/',
      method: 'GET',
    });
    expect(mockedHttp).toHaveBeenCalledWith({
      url: 'https://example.com/',
      method: 'GET',
    });

    const denied = createPluginCapabilities(
      createManifest(['log']),
      createHost(),
      'scope',
      false,
    );
    expect(denied.http).toBeUndefined();
  });

  it('exposes ffmpeg only when permitted', () => {
    const host = createHost();
    const ffmpeg = {
      available: true,
      version: '6.0.1',
      probe: jest.fn(async () => ({ durationMs: 0, streams: [] })),
      transcode: jest.fn(async () => ({ id: 'op' })),
      extractAudio: jest.fn(async () => ({ id: 'op' })),
      mergeStreams: jest.fn(async () => ({ id: 'op' })),
      generateThumbnail: jest.fn(async () => ({ id: 'op' })),
      status: jest.fn(() => ({ state: 'running' as const })),
      abort: jest.fn(() => true),
    };
    host.createFfmpegCapability = jest.fn(() => ffmpeg);
    const allowed = createPluginCapabilities(
      createManifest(['ffmpeg']),
      host,
      'scope',
      false,
      undefined,
      { mode: 'hook', taskId: 'task-1' },
    );
    expect(allowed.ffmpeg).toBe(ffmpeg);
    expect(host.createFfmpegCapability).toHaveBeenCalledWith(
      'builtin.http-test',
      { mode: 'hook', taskId: 'task-1' },
    );

    const denied = createPluginCapabilities(
      createManifest(['log']),
      createHost(),
      'scope',
      false,
    );
    expect(denied.ffmpeg).toBeUndefined();
  });

  it('provides bounded crypto helpers', () => {
    const crypto = createPluginCrypto();

    expect(crypto.digest('sha256', 'abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(crypto.hmac('sha256', 'key', 'data')).toMatch(/^[0-9a-f]{64}$/);
    expect(crypto.base64Encode('hello')).toBe('aGVsbG8=');
    expect(crypto.base64Decode('aGVsbG8=')).toBe('hello');
    expect(crypto.randomBytes(16)).toMatch(/^[0-9a-f]{32}$/);
    expect(() => crypto.randomBytes(0)).toThrow('随机字节长度');
    expect(() =>
      crypto.digest('sha512' as 'sha256', 'abc'),
    ).toThrow('不支持的摘要算法');
  });
});
