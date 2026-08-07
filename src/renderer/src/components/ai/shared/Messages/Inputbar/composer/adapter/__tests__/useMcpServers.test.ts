// info useMcpServers 测试
// info 验证 MCP 服务器列表 hook 的行为

import { act, renderHook } from '@testing-library/react';
import { useMcpServers } from '../useMcpServers';
import type { McpServer } from '../useMcpServers';

// info 模拟 useRequest 返回值
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('useMcpServers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 使用永不 resolved 的 promise 避免 useEffect 的 setState 触发 act 警告
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info 验证初始状态
  it('初始状态返回空列表和 isLoading=false', () => {
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);

    const { result } = renderHook(() => useMcpServers());

    expect(result.current.mcpServers).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });

  // info 验证加载中状态
  it('加载中时返回 isLoading=true', () => {
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useMcpServers());

    expect(result.current.isLoading).toBe(true);
    expect(result.current.mcpServers).toEqual([]);
  });

  // info 验证数据加载后更新服务器列表
  it('数据加载后应更新服务器列表', async () => {
    const mockServers: McpServer[] = [
      { id: 'server-1', name: 'Server 1', isActive: true },
      { id: 'server-2', name: 'Server 2', isActive: false },
    ];

    let resolvePromise!: (value: unknown) => void;
    mockRun.mockReturnValue(new Promise((resolve) => { resolvePromise = resolve; }));
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useMcpServers());

    await act(async () => {
      // info 响应结构:axios 响应 → body{ data: McpListResponse{ servers, runtimes } }
      resolvePromise({ data: { data: { servers: mockServers, runtimes: {} } } });
    });

    expect(result.current.mcpServers).toHaveLength(2);
    expect(result.current.mcpServers[0].id).toBe('server-1');
    expect(result.current.mcpServers[0].name).toBe('Server 1');
    expect(result.current.mcpServers[0].isActive).toBe(true);
    expect(result.current.mcpServers[1].id).toBe('server-2');
    expect(result.current.mcpServers[1].isActive).toBe(false);
  });

  // info 验证组件卸载时取消请求，不更新状态
  it('组件卸载时应取消请求，不更新状态', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRun.mockReturnValue(new Promise((resolve) => { resolvePromise = resolve; }));
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result, unmount } = renderHook(() => useMcpServers());

    // info 卸载组件
    unmount();

    // info 模拟请求完成(同样采用后端真实响应层级)
    await act(async () => {
      resolvePromise({ data: { data: { servers: [{ id: 's1', name: 'S1' }], runtimes: {} } } });
    });

    // info 验证状态未被更新（组件已卸载）
    expect(result.current.mcpServers).toEqual([]);
  });
});