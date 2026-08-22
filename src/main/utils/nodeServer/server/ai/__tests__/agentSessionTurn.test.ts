// info agentSessionTurn IPC 处理器测试
// info 覆盖 beginTurn / enqueueUserMessage / dispatchApproval / markTurnTerminal / closeSession

// info 模拟 logger（避免依赖 pino 实际输出）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 模拟 AgentSessionRuntimeService（隔离业务逻辑层，仅验证 IPC 转发）
jest.mock('../../../../aiRuntime/agentSession/AgentSessionRuntimeService', () => {
  const mockService = {
    beginTurn: jest.fn(),
    enqueueUserMessage: jest.fn(),
    markTurnTerminal: jest.fn(),
    closeSession: jest.fn(),
  };
  return {
    getAgentSessionRuntimeService: jest.fn(() => mockService),
    __mockService: mockService,
  };
});

// info 模拟 ToolApprovalRegistry（隔离审批注册表实现）
jest.mock('../../../../aiRuntime/runtimes/claudeCode/ToolApprovalRegistry', () => ({
  toolApprovalRegistry: {
    dispatch: jest.fn(),
  },
}));

import {
  beginAgentSessionTurn,
  enqueueAgentSessionUserMessage,
  dispatchAgentSessionApproval,
  markAgentSessionTurnTerminal,
  closeAgentSession,
  resolveAgentSession,
} from '../agentSessionTurn';
import { getAgentSessionRuntimeService } from '../../../../aiRuntime/agentSession/AgentSessionRuntimeService';
import { toolApprovalRegistry } from '../../../../aiRuntime/runtimes/claudeCode/ToolApprovalRegistry';

// info 辅助函数：构造 LogicFuncProps 请求
const buildRequest = <B>(body: Partial<B>): { requestBody: { body: B } } => {
  return {
    requestBody: {
      body: body as B,
    },
  } as { requestBody: { body: B } };
};

// info 辅助函数：获取 mock service
const getMockService = (): {
  beginTurn: jest.Mock;
  enqueueUserMessage: jest.Mock;
  markTurnTerminal: jest.Mock;
  closeSession: jest.Mock;
} => {
  return (getAgentSessionRuntimeService as jest.Mock)();
};

describe('agentSessionTurn IPC handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('beginAgentSessionTurn', () => {
    it('参数完整时调用 service.beginTurn 并返回 turnId', async () => {
      const mockService = getMockService();
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-123',
        abortController: new AbortController(),
      });

      const result = await beginAgentSessionTurn(
        buildRequest({
          sessionId: 'session-1',
          topicId: 'agent-session:session-1',
          agentId: 'agent-1',
          agentType: 'claude-code',
          userMessage: '你好',
        }) as never,
      );

      // info 验证调用参数透传
      expect(mockService.beginTurn).toHaveBeenCalledWith({
        sessionId: 'session-1',
        topicId: 'agent-session:session-1',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: '你好',
        headless: undefined,
      });
      // info 验证返回的 turnId
      expect(result.data).toEqual({ success: true, turnId: 'turn-123' });
    });

    it('headless 参数被正确传递', async () => {
      const mockService = getMockService();
      mockService.beginTurn.mockReturnValue({
        turnId: 'turn-456',
        abortController: new AbortController(),
      });

      await beginAgentSessionTurn(
        buildRequest({
          sessionId: 'session-2',
          topicId: 'agent-session:session-2',
          agentId: 'agent-1',
          agentType: 'claude-code',
          userMessage: '静默任务',
          headless: true,
        }) as never,
      );

      expect(mockService.beginTurn).toHaveBeenCalledWith(
        expect.objectContaining({ headless: true }),
      );
    });

    it('缺少 sessionId 时返回 success: false', async () => {
      const mockService = getMockService();
      const result = await beginAgentSessionTurn(
        buildRequest({
          topicId: 'agent-session:session-3',
          agentId: 'agent-1',
          agentType: 'claude-code',
          userMessage: '消息',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.beginTurn).not.toHaveBeenCalled();
    });

    it('缺少 userMessage 时返回 success: false', async () => {
      const mockService = getMockService();
      const result = await beginAgentSessionTurn(
        buildRequest({
          sessionId: 'session-4',
          topicId: 'agent-session:session-4',
          agentId: 'agent-1',
          agentType: 'claude-code',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.beginTurn).not.toHaveBeenCalled();
    });

    it('service.beginTurn 抛出异常时返回 success: false', async () => {
      const mockService = getMockService();
      mockService.beginTurn.mockImplementation(() => {
        throw new Error('runtime error');
      });

      const result = await beginAgentSessionTurn(
        buildRequest({
          sessionId: 'session-5',
          topicId: 'agent-session:session-5',
          agentId: 'agent-1',
          agentType: 'claude-code',
          userMessage: '消息',
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });
  });

  describe('enqueueAgentSessionUserMessage', () => {
    it('参数完整时调用 service.enqueueUserMessage', async () => {
      const mockService = getMockService();

      const result = await enqueueAgentSessionUserMessage(
        buildRequest({
          sessionId: 'session-6',
          message: 'Steer 消息',
          skills: ['skill-1', 'sub-agent'],
          cwd: '/workspace',
        }) as never,
      );

      expect(mockService.enqueueUserMessage).toHaveBeenCalledWith(
        'session-6',
        'Steer 消息',
        ['skill-1', 'sub-agent'],
        '/workspace',
      );
      expect(result.data).toEqual({ success: true });
    });

    it('缺少 sessionId 时返回 success: false', async () => {
      const mockService = getMockService();
      const result = await enqueueAgentSessionUserMessage(
        buildRequest({
          message: '消息',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.enqueueUserMessage).not.toHaveBeenCalled();
    });

    it('缺少 message 时返回 success: false', async () => {
      const mockService = getMockService();
      const result = await enqueueAgentSessionUserMessage(
        buildRequest({
          sessionId: 'session-7',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.enqueueUserMessage).not.toHaveBeenCalled();
    });

    it('service.enqueueUserMessage 抛出异常时返回 success: false', async () => {
      const mockService = getMockService();
      mockService.enqueueUserMessage.mockImplementation(() => {
        throw new Error('queue error');
      });

      const result = await enqueueAgentSessionUserMessage(
        buildRequest({
          sessionId: 'session-8',
          message: '消息',
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });
  });

  describe('dispatchAgentSessionApproval', () => {
    it('批准决策时调用 registry.dispatch 并返回 success: true', async () => {
      (toolApprovalRegistry.dispatch as jest.Mock).mockReturnValue(true);

      const result = await dispatchAgentSessionApproval(
        buildRequest({
          approvalId: 'approval-1',
          approved: true,
        }) as never,
      );

      expect(toolApprovalRegistry.dispatch).toHaveBeenCalledWith('approval-1', {
        approved: true,
        reason: undefined,
        updatedInput: undefined,
      });
      expect(result.data).toEqual({ success: true });
    });

    it('拒绝决策时传递 reason', async () => {
      (toolApprovalRegistry.dispatch as jest.Mock).mockReturnValue(true);

      await dispatchAgentSessionApproval(
        buildRequest({
          approvalId: 'approval-2',
          approved: false,
          reason: '用户拒绝',
        }) as never,
      );

      expect(toolApprovalRegistry.dispatch).toHaveBeenCalledWith(
        'approval-2',
        expect.objectContaining({
          approved: false,
          reason: '用户拒绝',
        }),
      );
    });

    it('registry.dispatch 返回 false（approvalId 未知）时返回 success: false', async () => {
      (toolApprovalRegistry.dispatch as jest.Mock).mockReturnValue(false);

      const result = await dispatchAgentSessionApproval(
        buildRequest({
          approvalId: 'unknown-approval',
          approved: true,
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });

    it('缺少 approvalId 时返回 success: false', async () => {
      const result = await dispatchAgentSessionApproval(
        buildRequest({
          approved: true,
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(toolApprovalRegistry.dispatch).not.toHaveBeenCalled();
    });

    it('registry.dispatch 抛出异常时返回 success: false', async () => {
      (toolApprovalRegistry.dispatch as jest.Mock).mockImplementation(() => {
        throw new Error('dispatch error');
      });

      const result = await dispatchAgentSessionApproval(
        buildRequest({
          approvalId: 'approval-3',
          approved: true,
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });
  });

  describe('markAgentSessionTurnTerminal', () => {
    it('success 状态正确派发', async () => {
      const mockService = getMockService();

      const result = await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-9',
          status: 'success',
        }) as never,
      );

      expect(mockService.markTurnTerminal).toHaveBeenCalledWith(
        'session-9',
        'success',
      );
      expect(result.data).toEqual({ success: true });
    });

    it('paused 状态正确派发', async () => {
      const mockService = getMockService();

      await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-10',
          status: 'paused',
        }) as never,
      );

      expect(mockService.markTurnTerminal).toHaveBeenCalledWith(
        'session-10',
        'paused',
      );
    });

    it('error 状态正确派发', async () => {
      const mockService = getMockService();

      await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-11',
          status: 'error',
        }) as never,
      );

      expect(mockService.markTurnTerminal).toHaveBeenCalledWith(
        'session-11',
        'error',
      );
    });

    it('非法 status 值返回 success: false', async () => {
      const mockService = getMockService();

      const result = await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-12',
          status: 'invalid',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.markTurnTerminal).not.toHaveBeenCalled();
    });

    it('缺少 sessionId 时返回 success: false', async () => {
      const mockService = getMockService();

      const result = await markAgentSessionTurnTerminal(
        buildRequest({
          status: 'success',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.markTurnTerminal).not.toHaveBeenCalled();
    });

    it('缺少 status 时返回 success: false', async () => {
      const mockService = getMockService();

      const result = await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-13',
        }) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.markTurnTerminal).not.toHaveBeenCalled();
    });

    it('service.markTurnTerminal 抛出异常时返回 success: false', async () => {
      const mockService = getMockService();
      mockService.markTurnTerminal.mockImplementation(() => {
        throw new Error('mark error');
      });

      const result = await markAgentSessionTurnTerminal(
        buildRequest({
          sessionId: 'session-14',
          status: 'success',
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });
  });

  describe('closeAgentSession', () => {
    it('参数完整时调用 service.closeSession', async () => {
      const mockService = getMockService();

      const result = await closeAgentSession(
        buildRequest({
          sessionId: 'session-15',
        }) as never,
      );

      expect(mockService.closeSession).toHaveBeenCalledWith('session-15');
      expect(result.data).toEqual({ success: true });
    });

    it('缺少 sessionId 时返回 success: false', async () => {
      const mockService = getMockService();

      const result = await closeAgentSession(
        buildRequest({}) as never,
      );

      expect(result.data.success).toBe(false);
      expect(mockService.closeSession).not.toHaveBeenCalled();
    });

    it('service.closeSession 抛出异常时返回 success: false', async () => {
      const mockService = getMockService();
      mockService.closeSession.mockImplementation(() => {
        throw new Error('close error');
      });

      const result = await closeAgentSession(
        buildRequest({
          sessionId: 'session-16',
        }) as never,
      );

      expect(result.data.success).toBe(false);
    });
  });

  // info ============ resolveAgentSession ============
  describe('resolveAgentSession', () => {
    // info 按 agentId + workspacePath 生成确定性 sessionId
    it('生成确定性 sessionId（agentId + workspacePath）', async () => {
      const result = await resolveAgentSession(
        buildRequest({
          agentId: 'agent-1',
          workspacePath: '/tmp/workspace',
        }) as never,
      );

      expect(result.data.sessionId).toBe('agent-1--tmp-workspace');
    });

    // info workspacePath 为空时仍生成 sessionId（仅 agentId）
    it('workspacePath 为空时生成基于 agentId 的 sessionId', async () => {
      const result = await resolveAgentSession(
        buildRequest({
          agentId: 'agent-2',
          workspacePath: '',
        }) as never,
      );

      expect(result.data.sessionId).toBe('agent-2-');
    });

    // info 缺少 agentId 时返回空 sessionId
    it('缺少 agentId 时返回空 sessionId', async () => {
      const result = await resolveAgentSession(
        buildRequest({}) as never,
      );

      expect(result.data.sessionId).toBe('');
    });
  });
});
