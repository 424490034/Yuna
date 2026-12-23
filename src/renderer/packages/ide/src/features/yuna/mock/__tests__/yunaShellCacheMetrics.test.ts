/** yunaShellMock 指标通道契约测试：线程缓存与轮次延迟必须转发 chatRpc，不得落 null 兜底。 */
import { createYunaShellMock } from '../../../../../../agent-chat/src/mock/yunaShellMock';

/** axiosInstance mock：post 行为由用例定制 */
const mockPost = jest.fn();

// info mock axiosInstance，仅验证指标通道转发 URL 与 action/args 载荷
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { post: (...args: unknown[]) => mockPost(...args) },
}));

/** 注入平台 electron 环境 */
const installPlatformElectron = (): void => {
  (window as unknown as { electron?: unknown }).electron = {
    ipcRenderer: {
      invokeMessage: jest.fn(),
      sendMessage: jest.fn(),
      on: jest.fn(),
      off: jest.fn(),
    },
  };
};

describe('yunaShellMock 指标通道', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installPlatformElectron();
  });

  afterEach(() => {
    delete (window as unknown as { electron?: unknown }).electron;
  });

  it('usageStats:threadMetrics 转发 /ide/chat/rpc 并保留 threadId 参数', async () => {
    mockPost.mockResolvedValue({
      data: { ok: true, metrics: { turns: 6, inputTokens: 100, cacheReadTokens: 80 } },
    });
    const shell = createYunaShellMock();

    const result = await shell.invoke('usageStats:threadMetrics', 'thread-1');

    expect(mockPost).toHaveBeenCalledWith(
      '/ide/chat/rpc',
      expect.objectContaining({
        action: 'usageStats:threadMetrics',
        args: ['thread-1'],
      }),
      expect.objectContaining({ timeout: 300_000 }),
    );
    expect(result).toEqual({
      ok: true,
      metrics: { turns: 6, inputTokens: 100, cacheReadTokens: 80 },
    });
  });

  it('chat:latencyMetrics 转发 /ide/chat/rpc 并保留查询对象', async () => {
    mockPost.mockResolvedValue({
      data: { ok: true, last: null, recent: [{ turnId: 'turn-1', durationMs: 120 }] },
    });
    const shell = createYunaShellMock();

    const result = await shell.invoke('chat:latencyMetrics', { threadId: 'thread-1', limit: 5 });

    expect(mockPost).toHaveBeenCalledWith(
      '/ide/chat/rpc',
      expect.objectContaining({
        action: 'chat:latencyMetrics',
        args: [{ threadId: 'thread-1', limit: 5 }],
      }),
      expect.objectContaining({ timeout: 300_000 }),
    );
    expect(result).toEqual({
      ok: true,
      last: null,
      recent: [{ turnId: 'turn-1', durationMs: 120 }],
    });
  });
});
