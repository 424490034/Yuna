// info yuna MCP 数据源 Hook 测试：列表、保存保留字段、启停删除参数与失败回滚
import { act, renderHook, waitFor } from '@testing-library/react';
import type { McpOperationResult } from '../useYunaMcpSource';

// info 避免加载完整 yuna 面板入口
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => ({
    installPlatformYunaShell: jest.fn(),
  }),
);

import { useYunaMcpSource } from '../useYunaMcpSource';

// info yuna 配置样例（含宿主扩展字段）
const sampleServer = {
  id: 's1',
  name: 'Demo',
  enabled: true,
  transport: 'http',
  url: 'https://mcp.example.com',
  autoStart: true,
  autoApproveTools: ['read_file'],
  disabledTools: ['write_file'],
  disabledAutoApproveTools: ['delete_file'],
  isTrusted: true,
  sortOrder: 7,
  shareWithOpenclaw: false,
};

// info 注入测试壳
const installShell = (invoke: jest.Mock): void => {
  (window as unknown as { yunaShell?: { invoke: jest.Mock } }).yunaShell = {
    invoke,
  };
};

// info 清理测试壳
const clearShell = (): void => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
};

// info 默认列表回包
const mockListInvoke = (invoke: jest.Mock): void => {
  invoke.mockImplementation((channel: string) => {
    if (channel === 'mcp:getServers') {
      return Promise.resolve({ ok: true, servers: [sampleServer] });
    }
    if (channel === 'mcp:getStatuses') {
      return Promise.resolve({
        ok: true,
        statuses: [{ id: 's1', status: 'connected', tools: [{ name: 'a' }] }],
      });
    }
    return Promise.resolve({ ok: true });
  });
};

describe('useYunaMcpSource', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    clearShell();
  });

  it('列表与状态走 yuna mcp:getServers/getStatuses', async () => {
    const invoke = jest.fn();
    mockListInvoke(invoke);
    installShell(invoke);

    const { result } = renderHook(() => useYunaMcpSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(invoke).toHaveBeenCalledWith('mcp:getServers');
    expect(invoke).toHaveBeenCalledWith('mcp:getStatuses');
    expect(result.current.servers[0]).toMatchObject({
      id: 's1',
      transport: 'streamableHttp',
      isActive: true,
    });
    expect(result.current.runtimes.s1).toMatchObject({
      serverId: 's1',
      status: 'connected',
      toolCount: 1,
    });
  });

  it('更新保存保留宿主 autoApproveTools/disabledTools/isTrusted/sortOrder', async () => {
    const invoke = jest.fn();
    mockListInvoke(invoke);
    installShell(invoke);

    const { result } = renderHook(() => useYunaMcpSource());
    await waitFor(() => expect(result.current.servers).toHaveLength(1));

    let response: McpOperationResult = { ok: false };
    await act(async () => {
      response = await result.current.updateServer('s1', { name: 'Renamed' });
    });
    expect(response.ok).toBe(true);

    const saveCall = invoke.mock.calls.find(
      ([channel]) => channel === 'mcp:saveServer',
    );
    expect(saveCall?.[1]).toMatchObject({
      id: 's1',
      name: 'Renamed',
      transport: 'http',
      autoApproveTools: ['read_file'],
      disabledTools: ['write_file'],
      disabledAutoApproveTools: ['delete_file'],
      isTrusted: true,
      sortOrder: 7,
    });
  });

  it('启停/重启/删除参数使用 serverId', async () => {
    const invoke = jest.fn();
    mockListInvoke(invoke);
    installShell(invoke);

    const { result } = renderHook(() => useYunaMcpSource());
    await waitFor(() => expect(result.current.servers).toHaveLength(1));

    let startOk = false;
    let stopOk = false;
    let restartOk = false;
    let removeOk = false;
    await act(async () => {
      startOk = (await result.current.startServer('s1')).ok;
      stopOk = (await result.current.stopServer('s1')).ok;
      restartOk = (await result.current.restartServer('s1')).ok;
      removeOk = (await result.current.removeServer('s1')).ok;
    });

    expect(startOk).toBe(true);
    expect(stopOk).toBe(true);
    expect(restartOk).toBe(true);
    expect(removeOk).toBe(true);
    expect(invoke).toHaveBeenCalledWith('mcp:startServer', { id: 's1' });
    expect(invoke).toHaveBeenCalledWith('mcp:stopServer', { id: 's1' });
    expect(invoke).toHaveBeenCalledWith('mcp:restartServer', { id: 's1' });
    expect(invoke).toHaveBeenCalledWith('mcp:deleteServer', { id: 's1' });
  });

  it('启停失败回滚状态并清理 busy', async () => {
    const invoke = jest.fn();
    let rejectStop: (reason?: unknown) => void = () => undefined;
    const pendingStop = new Promise<unknown>((_resolve, reject) => {
      rejectStop = reject;
    });
    invoke.mockImplementation((channel: string) => {
      if (channel === 'mcp:getServers') {
        return Promise.resolve({ ok: true, servers: [sampleServer] });
      }
      if (channel === 'mcp:getStatuses') {
        return Promise.resolve({
          ok: true,
          statuses: [{ id: 's1', status: 'connected', tools: [] }],
        });
      }
      if (channel === 'mcp:stopServer') {
        return pendingStop;
      }
      return Promise.resolve({ ok: true });
    });
    installShell(invoke);

    const { result } = renderHook(() => useYunaMcpSource());
    await waitFor(() =>
      expect(result.current.runtimes.s1.status).toBe('connected'),
    );

    let operation: Promise<McpOperationResult> = Promise.resolve({ ok: true });
    act(() => {
      operation = result.current.stopServer('s1');
    });
    await waitFor(() =>
      expect(result.current.runtimes.s1.status).toBe('disconnected'),
    );
    expect(result.current.busyServerIds).toContain('s1');

    let response: McpOperationResult = { ok: true };
    await act(async () => {
      rejectStop(new Error('stop failed'));
      response = await operation;
    });

    expect(response.ok).toBe(false);
    expect(response.error).toBe('stop failed');
    await waitFor(() =>
      expect(result.current.runtimes.s1.status).toBe('connected'),
    );
    expect(result.current.busyServerIds).not.toContain('s1');
  });
});
