// info AgentSession API hooks 测试
// info 验证 5 个 AgentSession 端点 hooks 的行为

import { renderHook } from '@testing-library/react';
import {
  useAgentSessionPrewarm,
  useAgentSessionCloseWarm,
  useAgentSessionBeginTurn,
  useAgentSessionSendMessage,
  useAgentSessionCloseSession,
  useAgentSessionResolve,
} from '../agentSession';

// info 模拟 useRequest
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('AgentSession API hooks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info useAgentSessionPrewarm 初始状态
  it('useAgentSessionPrewarm 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionPrewarm());
    expect(result.current[0].loading).toBe(false);
  });

  // info useAgentSessionCloseWarm 初始状态
  it('useAgentSessionCloseWarm 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionCloseWarm());
    expect(result.current[0].loading).toBe(false);
  });

  // info useAgentSessionBeginTurn 初始状态
  it('useAgentSessionBeginTurn 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionBeginTurn());
    expect(result.current[0].loading).toBe(false);
  });

  // info useAgentSessionSendMessage 初始状态
  it('useAgentSessionSendMessage 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionSendMessage());
    expect(result.current[0].loading).toBe(false);
  });

  // info useAgentSessionCloseSession 初始状态
  it('useAgentSessionCloseSession 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionCloseSession());
    expect(result.current[0].loading).toBe(false);
  });

  // info useAgentSessionResolve 初始状态
  it('useAgentSessionResolve 初始返回 loading=false', () => {
    const { result } = renderHook(() => useAgentSessionResolve());
    expect(result.current[0].loading).toBe(false);
  });
});
