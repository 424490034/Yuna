/**
 * @jest-environment node
 */
// info customFetch 直连语义单测：未配置模型代理时必须使用独立 direct session，
// info 禁止隐式继承系统代理（否则用户未配置模型代理也会被系统代理拦截）

const mockSessionFetch = jest.fn(async () => new Response('session-ok'));
const mockSetProxy = jest.fn(async (_config: { mode: 'direct' }) => undefined);
const mockFromPartition = jest.fn(() => ({
  setProxy: mockSetProxy,
  fetch: mockSessionFetch,
}));
const mockNetFetch = jest.fn(async () => new Response('net-ok'));

jest.mock(
  'electron',
  () => ({
    net: {
      fetch: (...args: unknown[]) => mockNetFetch(...(args as [])),
    },
    session: {
      fromPartition: (...args: unknown[]) => mockFromPartition(...(args as [])),
    },
  }),
  { virtual: true },
);

jest.mock('../../../logger', () => ({
  aiLogger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import {
  clearCustomFetchCacheForTest,
  customFetch,
  setCustomFetchRuntime,
} from '../customFetch';

/** 覆写 process.versions.electron（模拟 Electron 主进程） */
function setElectronVersion(value: string | undefined): void {
  Object.defineProperty(process.versions, 'electron', {
    value,
    configurable: true,
    writable: true,
  });
}

describe('customFetch 未配置模型代理时强制直连', () => {
  const originalElectron = process.versions.electron;

  beforeEach(() => {
    jest.clearAllMocks();
    clearCustomFetchCacheForTest();
    setCustomFetchRuntime('auto');
    setElectronVersion('42.0.0');
  });

  afterAll(() => {
    clearCustomFetchCacheForTest();
    setElectronVersion(originalElectron);
  });

  it('使用独立 session 且显式 setProxy(direct)，不走默认会话 net.fetch', async () => {
    const resp = await customFetch('https://api.example.com/v1/chat/completions');
    expect(await resp.text()).toBe('session-ok');
    expect(mockFromPartition).toHaveBeenCalledWith('yuna-ai-direct', { cache: false });
    expect(mockSetProxy).toHaveBeenCalledWith({ mode: 'direct' });
    expect(mockSessionFetch).toHaveBeenCalledTimes(1);
    expect(mockNetFetch).not.toHaveBeenCalled();
  });

  it('同一进程内复用直连 session（不重复 setProxy）', async () => {
    await customFetch('https://api.example.com/a');
    await customFetch('https://api.example.com/b');
    expect(mockFromPartition).toHaveBeenCalledTimes(1);
    expect(mockSetProxy).toHaveBeenCalledTimes(1);
    expect(mockSessionFetch).toHaveBeenCalledTimes(2);
  });

  it('显式 Node 运行时（worker）不使用 Electron session', async () => {
    setCustomFetchRuntime('node');
    const globalFetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('node-ok'));
    const resp = await customFetch('https://api.example.com/a');
    expect(await resp.text()).toBe('node-ok');
    expect(mockFromPartition).not.toHaveBeenCalled();
    globalFetch.mockRestore();
  });

  it('session 创建失败时回退默认会话 net.fetch', async () => {
    mockFromPartition.mockImplementationOnce(() => {
      throw new Error('session unavailable');
    });
    const resp = await customFetch('https://api.example.com/a');
    expect(await resp.text()).toBe('net-ok');
    expect(mockNetFetch).toHaveBeenCalledTimes(1);
  });

  it('创建失败后冷却窗口内不重试，窗口外允许自愈', async () => {
    mockFromPartition.mockImplementationOnce(() => {
      throw new Error('not ready');
    });
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const first = await customFetch('https://api.example.com/a');
    expect(await first.text()).toBe('net-ok');
    expect(mockFromPartition).toHaveBeenCalledTimes(1);

    // info 冷却窗口内：不重建 session，继续回退默认会话
    nowSpy.mockReturnValue(1_000_000 + 1_000);
    const second = await customFetch('https://api.example.com/b');
    expect(await second.text()).toBe('net-ok');
    expect(mockFromPartition).toHaveBeenCalledTimes(1);

    // info 冷却窗口外：重新创建 session 并恢复直连
    nowSpy.mockReturnValue(1_000_000 + 31_000);
    const third = await customFetch('https://api.example.com/c');
    expect(await third.text()).toBe('session-ok');
    expect(mockFromPartition).toHaveBeenCalledTimes(2);
    nowSpy.mockRestore();
  });
});
