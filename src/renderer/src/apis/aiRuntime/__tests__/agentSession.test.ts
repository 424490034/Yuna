// info agentSession API hooks 测试
// info 验证 7 个 hooks 传入正确的 nodeServer 路由和 method

// info mock useRequest 避免触发真实 axios-hooks 调用
jest.mock('../../../hooks/useRequest', () => ({
  useRequest: jest.fn(() => [
    { data: null, loading: false, error: null },
    jest.fn(),
    jest.fn(),
  ]),
}));

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import {
  useAgentSessionPrewarm,
  useAgentSessionCloseWarm,
  useAgentSessionBeginTurn,
  useAgentSessionEnqueueUserMessage,
  useAgentSessionDispatchApproval,
  useAgentSessionMarkTurnTerminal,
  useAgentSessionCloseSession,
} from '../agentSession';

// info 辅助函数：验证 hook 传入指定路由
function expectHookCalledWithRoute(
  hook: () => unknown,
  route: NodeIPCServerUrl,
): void {
  hook();
  expect(useRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      url: route,
      method: 'post',
    }),
    { manual: true },
  );
}

describe('agentSession API hooks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('useAgentSessionPrewarm 使用 AIAgentSessionPrewarm 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionPrewarm,
      NodeIPCServerUrl.AIAgentSessionPrewarm,
    );
  });

  it('useAgentSessionCloseWarm 使用 AIAgentSessionCloseWarm 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionCloseWarm,
      NodeIPCServerUrl.AIAgentSessionCloseWarm,
    );
  });

  it('useAgentSessionBeginTurn 使用 AIAgentSessionBeginTurn 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionBeginTurn,
      NodeIPCServerUrl.AIAgentSessionBeginTurn,
    );
  });

  it('useAgentSessionEnqueueUserMessage 使用 AIAgentSessionEnqueueUserMessage 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionEnqueueUserMessage,
      NodeIPCServerUrl.AIAgentSessionEnqueueUserMessage,
    );
  });

  it('useAgentSessionDispatchApproval 使用 AIAgentSessionDispatchApproval 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionDispatchApproval,
      NodeIPCServerUrl.AIAgentSessionDispatchApproval,
    );
  });

  it('useAgentSessionMarkTurnTerminal 使用 AIAgentSessionMarkTurnTerminal 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionMarkTurnTerminal,
      NodeIPCServerUrl.AIAgentSessionMarkTurnTerminal,
    );
  });

  it('useAgentSessionCloseSession 使用 AIAgentSessionCloseSession 路由', () => {
    expectHookCalledWithRoute(
      useAgentSessionCloseSession,
      NodeIPCServerUrl.AIAgentSessionCloseSession,
    );
  });

  it('所有 hooks 均使用 manual: true（手动触发）', () => {
    useAgentSessionPrewarm();
    useAgentSessionCloseWarm();
    useAgentSessionBeginTurn();
    useAgentSessionEnqueueUserMessage();
    useAgentSessionDispatchApproval();
    useAgentSessionMarkTurnTerminal();
    useAgentSessionCloseSession();

    const callCount = (useRequest as jest.Mock).mock.calls.length;
    expect(callCount).toBe(7);
    for (const call of (useRequest as jest.Mock).mock.calls) {
      expect(call[1]).toEqual({ manual: true });
    }
  });
});

