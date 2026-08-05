// info useAgentSessionStats / useAgentWorkspaceWarning 测试
// info 验证上下文用量与工作区路径警告

import { renderHook } from '@testing-library/react';
import { useAgentSessionCompaction } from '../useAgentSessionStats';
import { useAgentWorkspaceWarning } from '../useAgentWorkspaceWarning';

describe('useAgentSessionCompaction', () => {
  // info 初始返回 idle 状态
  it('返回 idle 状态', () => {
    const { result } = renderHook(() => useAgentSessionCompaction('sess-1'));
    expect(result.current.status).toBe('idle');
  });
});

describe('useAgentWorkspaceWarning', () => {
  // info 空路径返回 null
  it('空路径返回 null', () => {
    const { result } = renderHook(() => useAgentWorkspaceWarning(undefined));
    expect(result.current).toBeNull();
  });

  // info 空字符串返回警告
  it('空字符串返回警告', () => {
    const { result } = renderHook(() => useAgentWorkspaceWarning('   '));
    expect(result.current).toBe('工作区路径为空');
  });

  // info Windows 盘符路径有效返回 null
  it('Windows 盘符路径有效', () => {
    const { result } = renderHook(() => useAgentWorkspaceWarning('C:\\workspace'));
    expect(result.current).toBeNull();
  });

  // info 相对路径返回格式警告
  it('相对路径返回格式警告', () => {
    const { result } = renderHook(() => useAgentWorkspaceWarning('workspace/foo'));
    expect(result.current).toBe('工作区路径格式无效');
  });
});
