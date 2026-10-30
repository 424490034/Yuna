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
  // info 平台内置斜杠命令（非 Claude Code 会话统一展示，避免菜单为空）
  const YUNA_MENU_COMMANDS = [
    '/compact',
    '/context',
    '/export',
    '/share',
    '/speak',
    '/transcribe',
    '/debugbundle',
    '/pause',
    '/resume',
    '/rewind',
    '/btw',
  ];

  // info 未指定 Agent 类型时返回平台内置命令
  it('未指定 Agent 类型时返回平台内置命令', () => {
    const { result } = renderHook(() => useAgentSessionSlashCommands());
    expect(result.current).toEqual(YUNA_MENU_COMMANDS);
  });

  // info claude-code 类型返回内置斜杠命令
  it('claude-code 类型返回内置斜杠命令', () => {
    const { result } = renderHook(() =>
      useAgentSessionSlashCommands('claude-code'),
    );
    expect(result.current).toEqual(['/clear', '/compact', '/context', '/usage']);
  });

  // info 非 Claude Code 类型统一返回平台内置命令
  it('非 Claude Code 类型返回平台内置命令', () => {
    const { result } = renderHook(() =>
      useAgentSessionSlashCommands('opencode'),
    );
    expect(result.current).toEqual(YUNA_MENU_COMMANDS);
  });
});
