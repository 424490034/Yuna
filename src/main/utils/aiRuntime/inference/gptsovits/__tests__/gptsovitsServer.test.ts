/**
 * GPT-SoVITS 服务播放等待单测。
 *
 * @jest-environment node
 */

jest.mock('../gptsovitsSettings', () => ({
  getGptSovitsSettings: () => ({
    engineDir: '',
    dataDir: '',
    downloadBase: '',
    pythonPath: '',
    repoPath: '',
    serverScript: '',
    logPath: '',
    baseURL: 'http://127.0.0.1:9866',
    speed: 1,
    idleUnloadSec: 0,
    autoStart: false,
    autoDownload: false,
  }),
  resolveGptSovitsBaseUrl: () => 'http://127.0.0.1:9866',
  resolveGptSovitsDataDir: () => '/tmp',
  resolveGptSovitsEngineDir: () => '/tmp',
  resolveGptSovitsPort: () => 9866,
}));

jest.mock('../gptsovitsEngine', () => ({
  gptSovitsDownloadState: { phase: 'idle' },
  inspectGptSovitsEngine: jest.fn(),
  installGptSovitsEngine: jest.fn(),
}));

import { waitGptSovitsPlayback } from '../gptsovitsServer';

/** 原始 fetch（用例后还原） */
const originalFetch = global.fetch;

/** 构造最小响应 */
const makeResponse = (body: unknown): Response =>
  ({
    ok: true,
    text: async () => JSON.stringify(body),
  }) as Response;

describe('waitGptSovitsPlayback', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('轮询到指定序号 idle 后结束', async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse({ seq: 7, state: 'playing' }))
      .mockResolvedValueOnce(makeResponse({ seq: 7, state: 'idle' }));

    await expect(waitGptSovitsPlayback(7, 1000)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('播放失败时抛出服务端错误', async () => {
    fetchMock.mockResolvedValue(
      makeResponse({ seq: 7, state: 'idle', error: '合成失败' }),
    );

    await expect(waitGptSovitsPlayback(7, 1000)).rejects.toThrow('合成失败');
  });
});
