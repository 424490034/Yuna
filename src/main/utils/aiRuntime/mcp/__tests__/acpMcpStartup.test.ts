/**
 * @jest-environment node
 */
// info acpMcpStartup 单测：有界窗口不阻塞会话、会话取消后迟到连接关闭、重复启动去重

const runtimeMock = {
  getRuntimeInfo: jest.fn(),
  connect: jest.fn(),
  disconnect: jest.fn(),
};
const storeMock = {
  getAll: jest.fn(),
};
const settingsMock = {
  readMcpStartupTimeoutMsSetting: jest.fn(() => 20),
};

jest.mock('../McpClientRuntime', () => ({ McpClientRuntime: runtimeMock }));
jest.mock('../../../nodeServer/store/ai/mcp', () => ({ McpServerStore: storeMock }));
jest.mock('../mcpStartupSettings', () => settingsMock);
jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { cancelAcpMcpStartup, startAcpMcpStartup } from '../acpMcpStartup';

/** 构造可控 Promise */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 等待微任务与定时器落定 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe('startAcpMcpStartup ACP 会话 MCP 启动窗口', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    runtimeMock.getRuntimeInfo.mockReturnValue({ status: 'disconnected' });
    runtimeMock.connect.mockResolvedValue({ status: 'connected' });
    runtimeMock.disconnect.mockResolvedValue(undefined);
    storeMock.getAll.mockResolvedValue([
      { id: 'srv-a', isActive: true, isBuiltin: false },
      { id: 'srv-b', isActive: false, isBuiltin: false },
      { id: 'builtin', isActive: true, isBuiltin: true },
    ]);
    settingsMock.readMcpStartupTimeoutMsSetting.mockReturnValue(20);
  });

  it('窗口到期立即返回，慢 server 不阻塞会话创建', async () => {
    const slow = deferred<{ status: string }>();
    runtimeMock.connect.mockReturnValueOnce(slow.promise);
    const startedAt = Date.now();
    await startAcpMcpStartup('thread-1');
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(runtimeMock.connect).toHaveBeenCalledTimes(1);
    expect(runtimeMock.connect).toHaveBeenCalledWith('srv-a');
    slow.resolve({ status: 'connected' });
    await flush();
  });

  it('会话取消后迟到连接落定即关闭，且重复取消幂等', async () => {
    const slow = deferred<{ status: string }>();
    runtimeMock.connect.mockReturnValueOnce(slow.promise);
    await startAcpMcpStartup('thread-2');
    cancelAcpMcpStartup('thread-2');
    cancelAcpMcpStartup('thread-2');
    runtimeMock.getRuntimeInfo.mockReturnValue({ status: 'connected' });
    slow.resolve({ status: 'connected' });
    await flush();
    await flush();
    expect(runtimeMock.disconnect).toHaveBeenCalledWith('srv-a');
    expect(runtimeMock.disconnect).toHaveBeenCalledTimes(1);
  });

  it('未取消时迟到连接保持，交给 MCP manager 继续持有', async () => {
    const slow = deferred<{ status: string }>();
    runtimeMock.connect.mockReturnValueOnce(slow.promise);
    await startAcpMcpStartup('thread-3');
    slow.resolve({ status: 'connected' });
    await flush();
    expect(runtimeMock.disconnect).not.toHaveBeenCalled();
  });

  it('只等待客户端声明下发的 server', async () => {
    runtimeMock.connect.mockResolvedValue({ status: 'connected' });
    await startAcpMcpStartup('thread-declared', undefined, ['srv-a']);
    expect(runtimeMock.connect).toHaveBeenCalledTimes(1);
    expect(runtimeMock.connect).toHaveBeenCalledWith('srv-a');
  });

  it('同一会话重复启动只执行一次', async () => {
    const slow = deferred<{ status: string }>();
    runtimeMock.connect.mockReturnValueOnce(slow.promise);
    const first = startAcpMcpStartup('thread-4');
    const second = startAcpMcpStartup('thread-4');
    await Promise.all([first, second]);
    expect(runtimeMock.connect).toHaveBeenCalledTimes(1);
    slow.resolve({ status: 'connected' });
    await flush();
  });
});
