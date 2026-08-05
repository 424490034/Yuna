// info useAgentSession 测试
// info 验证会话加载（detail + summaries 组合）与更新行为

import { act, renderHook } from '@testing-library/react';
import { useAgentSession, useUpdateAgentSession } from '../useAgentSession';

// info 模拟 useRequest 返回
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('useAgentSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 使用永不 resolved 的 promise 避免 useEffect 内 setState 触发 act 警告
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    // info detail 与 summary 两个 useRequest 实例
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info sessionId 为空时返回 null 且不发起请求
  it('sessionId 为空时返回 null', () => {
    const { result } = renderHook(() => useAgentSession(null));
    expect(result.current.session).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  // info 初始加载状态返回 null
  it('加载中返回 null 会话', () => {
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);
    const { result } = renderHook(() => useAgentSession('sess-1'));
    expect(result.current.session).toBeNull();
  });
});

describe('useUpdateAgentSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info 更新成功返回 true
  it('更新成功返回 true', async () => {
    mockRun.mockResolvedValue({ data: { success: true } });
    const { result } = renderHook(() => useUpdateAgentSession());
    await act(async () => {
      const ok = await result.current.updateSession({ sessionKey: 'sess-1', agentId: 'agent-2' });
      expect(ok).toBe(true);
    });
  });

  // info 更新失败返回 false
  it('更新失败返回 false', async () => {
    mockRun.mockRejectedValue(new Error('network'));
    const { result } = renderHook(() => useUpdateAgentSession());
    await act(async () => {
      const ok = await result.current.updateSession({ sessionKey: 'sess-1' });
      expect(ok).toBe(false);
    });
  });
});
