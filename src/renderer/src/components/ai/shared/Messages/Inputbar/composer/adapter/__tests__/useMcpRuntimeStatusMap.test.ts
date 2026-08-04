// info useMcpRuntimeStatusMap 测试
// info 验证 MCP 运行时状态映射 hook 的行为

import { renderHook } from '@testing-library/react';
import { useMcpRuntimeStatusMap } from '../useMcpRuntimeStatusMap';
import type { McpServer } from '../useMcpServers';

describe('useMcpRuntimeStatusMap', () => {
  // info 空数组应返回空对象
  it('空数组应返回空对象', () => {
    const { result } = renderHook(() => useMcpRuntimeStatusMap([]));

    expect(result.current).toEqual({});
  });

  // info 活跃服务器应映射为 connected
  it('活跃服务器应映射为 connected', () => {
    const servers: McpServer[] = [
      { id: 's1', name: 'Server 1', isActive: true },
    ];

    const { result } = renderHook(() => useMcpRuntimeStatusMap(servers));

    expect(result.current).toEqual({
      s1: { state: 'connected' },
    });
  });

  // info 非活跃服务器应映射为 disabled
  it('非活跃服务器应映射为 disabled', () => {
    const servers: McpServer[] = [
      { id: 's1', name: 'Server 1', isActive: false },
    ];

    const { result } = renderHook(() => useMcpRuntimeStatusMap(servers));

    expect(result.current).toEqual({
      s1: { state: 'disabled' },
    });
  });

  // info 混合服务器列表应返回正确映射
  it('混合服务器列表应返回正确映射', () => {
    const servers: McpServer[] = [
      { id: 's1', name: 'Active', isActive: true },
      { id: 's2', name: 'Disabled', isActive: false },
      { id: 's3', name: 'Active2', isActive: true },
    ];

    const { result } = renderHook(() => useMcpRuntimeStatusMap(servers));

    expect(result.current).toEqual({
      s1: { state: 'connected' },
      s2: { state: 'disabled' },
      s3: { state: 'connected' },
    });
  });

  // info 相同输入应返回相同引用（memoization）
  it('相同输入应返回相同引用', () => {
    const servers: McpServer[] = [
      { id: 's1', name: 'S1', isActive: true },
    ];

    const { result, rerender } = renderHook(
      ({ servers: s }) => useMcpRuntimeStatusMap(s),
      { initialProps: { servers } },
    );

    const firstResult = result.current;

    // info 重新渲染时传入相同数组引用
    rerender({ servers });

    expect(result.current).toBe(firstResult);
  });

  // info 不同输入应返回新引用
  it('不同输入应返回新引用', () => {
    const servers1: McpServer[] = [
      { id: 's1', name: 'S1', isActive: true },
    ];
    const servers2: McpServer[] = [
      { id: 's1', name: 'S1', isActive: true },
      { id: 's2', name: 'S2', isActive: false },
    ];

    const { result, rerender } = renderHook(
      ({ servers: s }) => useMcpRuntimeStatusMap(s),
      { initialProps: { servers: servers1 } },
    );

    const firstResult = result.current;

    rerender({ servers: servers2 });

    expect(result.current).not.toBe(firstResult);
  });

  // info 未设置 isActive 的服务器应视为 disabled
  it('未设置 isActive 的服务器应视为 disabled', () => {
    const servers: McpServer[] = [
      { id: 's1', name: 'Server 1' },
    ];

    const { result } = renderHook(() => useMcpRuntimeStatusMap(servers));

    expect(result.current).toEqual({
      s1: { state: 'disabled' },
    });
  });
});