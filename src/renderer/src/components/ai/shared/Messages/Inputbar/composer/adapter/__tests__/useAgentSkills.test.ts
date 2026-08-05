// info useAgentSkills 测试
// info 验证技能列表加载与会话斜杠命令

import { renderHook } from '@testing-library/react';
import { useAvailableSkills, useAgentSessionSlashCommands } from '../useAgentSkills';

// info 模拟 useRequest
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('useAvailableSkills', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info 初始返回空技能列表
  it('初始返回空技能列表', () => {
    const { result } = renderHook(() => useAvailableSkills('agent-1'));
    expect(result.current.skills).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });

  // info 加载中返回 isLoading=true
  it('加载中返回 isLoading=true', () => {
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);
    const { result } = renderHook(() => useAvailableSkills('agent-1'));
    expect(result.current.isLoading).toBe(true);
  });
});

describe('useAgentSessionSlashCommands', () => {
  // info 返回内置斜杠命令
  it('返回内置斜杠命令', () => {
    const { result } = renderHook(() => useAgentSessionSlashCommands('sess-1'));
    expect(result.current).toEqual(['/clear', '/compact', '/context', '/usage']);
  });
});
