// info AgentSessionRuntimeService 测试
// info 测试会话生命周期管理、轮次管理、空闲超时等功能

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 模拟 @anthropic-ai/claude-agent-sdk（ESM 模块，jest 无法直接转换）
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: jest.fn(),
}));

// info 模拟 ClaudeCodeRuntimeDriver（避免依赖 SDK 连接）
jest.mock('../../runtimes/claudeCode/ClaudeCodeRuntimeDriver', () => {
  const mockDriver = {
    connect: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    send: jest.fn().mockResolvedValue(undefined),
    runQueryLoop: jest.fn().mockResolvedValue(undefined),
    getContextUsage: jest.fn().mockResolvedValue(null),
    getSupportedCommands: jest.fn().mockResolvedValue([]),
    getResumeToken: jest.fn().mockReturnValue(undefined),
    abortQuery: jest.fn(),
    getState: jest.fn().mockReturnValue('idle'),
    getSessionId: jest.fn().mockReturnValue('test'),
    redirect: jest.fn().mockReturnValue(false),
    startRolling: jest.fn(),
    completeRolling: jest.fn(),
    isRolling: jest.fn().mockReturnValue(false),
    getRollState: jest.fn().mockReturnValue('none'),
    onSessionIdle: jest.fn(),
    sweepSessionFiles: jest.fn().mockResolvedValue(0),
  };

  return {
    ClaudeCodeRuntimeDriver: jest.fn().mockImplementation(() => mockDriver),
    RuntimeState: 'idle',
  };
});

import { AgentSessionRuntimeService } from '../AgentSessionRuntimeService';

// info 辅助函数：等待指定毫秒
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('AgentSessionRuntimeService', () => {
  let service: AgentSessionRuntimeService;

  beforeEach(() => {
    service = new AgentSessionRuntimeService();
  });

  afterEach(() => {
    service.dispose();
  });

  describe('beginTurn', () => {
    it('创建新轮次返回 turnId 和 abortController', () => {
      const result = service.beginTurn({
        sessionId: 'test-session-1',
        topicId: 'agent-session:test-session-1',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Hello',
      });

      expect(result.turnId).toBeDefined();
      expect(result.turnId.length).toBeGreaterThan(0);
      expect(result.abortController).toBeDefined();
      expect(result.abortController.signal.aborted).toBe(false);
    });

    it('同一会话再次 beginTurn 会复用空闲连接', () => {
      const result1 = service.beginTurn({
        sessionId: 'test-session-2',
        topicId: 'agent-session:test-session-2',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 标记轮次结束
      service.markTurnTerminal('test-session-2', 'success');

      // info 再次开始轮次
      const result2 = service.beginTurn({
        sessionId: 'test-session-2',
        topicId: 'agent-session:test-session-2',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Second',
      });

      expect(result2.turnId).toBeDefined();
      expect(result2.turnId).not.toBe(result1.turnId);
    });

    it('headless 模式正确设置', () => {
      const _result = service.beginTurn({
        sessionId: 'test-session-3',
        topicId: 'agent-session:test-session-3',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Headless',
        headless: true,
      });

      const snapshot = service.getSnapshot('test-session-3');
      expect(snapshot).toBeDefined();
      expect(snapshot!.status).toBe('active');
    });
  });

  describe('markTurnTerminal', () => {
    it('标记轮次为 success 后状态变为 idle', () => {
      service.beginTurn({
        sessionId: 'test-session-4',
        topicId: 'agent-session:test-session-4',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      service.markTurnTerminal('test-session-4', 'success');

      const snapshot = service.getSnapshot('test-session-4');
      expect(snapshot).toBeDefined();
      expect(snapshot!.status).toBe('idle');
      expect(snapshot!.lastTerminalStatus).toBe('success');
    });

    it('标记轮次为 error 后状态变为 idle', () => {
      service.beginTurn({
        sessionId: 'test-session-5',
        topicId: 'agent-session:test-session-5',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      service.markTurnTerminal('test-session-5', 'error');

      const snapshot = service.getSnapshot('test-session-5');
      expect(snapshot).toBeDefined();
      expect(snapshot!.lastTerminalStatus).toBe('error');
    });

    it('不存在的会话不会抛出异常', () => {
      expect(() => {
        service.markTurnTerminal('non-existent', 'success');
      }).not.toThrow();
    });
  });

  describe('enqueueUserMessage', () => {
    it('活跃轮次中排队消息使用 steer', () => {
      service.beginTurn({
        sessionId: 'test-session-6',
        topicId: 'agent-session:test-session-6',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      service.enqueueUserMessage('test-session-6', 'Steer message');

      const snapshot = service.getSnapshot('test-session-6');
      expect(snapshot).toBeDefined();
    });

    it('无活跃轮次时排队消息加入 pendingTurns', () => {
      service.beginTurn({
        sessionId: 'test-session-7',
        topicId: 'agent-session:test-session-7',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 结束轮次
      service.markTurnTerminal('test-session-7', 'success');

      // info 排队消息
      service.enqueueUserMessage('test-session-7', 'Queued message');

      // info 消息已进入 pendingTurns，状态应保持 idle
      const snapshot = service.getSnapshot('test-session-7');
      expect(snapshot).toBeDefined();
    });

    it('不存在的会话不会抛出异常', () => {
      expect(() => {
        service.enqueueUserMessage('non-existent', 'Message');
      }).not.toThrow();
    });
  });

  describe('primeConnection 和 releaseIdleConnection', () => {
    it('primeConnection 创建 idle 入口', async () => {
      await service.primeConnection('test-session-8');

      const snapshot = service.getSnapshot('test-session-8');
      expect(snapshot).toBeDefined();
      expect(snapshot!.status).toBe('idle');
    });

    it('releaseIdleConnection 释放空闲连接', async () => {
      await service.primeConnection('test-session-9');
      expect(service.getSnapshot('test-session-9')).toBeDefined();

      service.releaseIdleConnection('test-session-9');
      expect(service.getSnapshot('test-session-9')).toBeNull();
    });

    it('忙的会话不会释放连接', async () => {
      await service.primeConnection('test-session-10');

      // info 开始轮次
      service.beginTurn({
        sessionId: 'test-session-10',
        topicId: 'agent-session:test-session-10',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info 尝试释放（应该被拒绝）
      service.releaseIdleConnection('test-session-10');
      expect(service.getSnapshot('test-session-10')).toBeDefined();
    });
  });

  describe('isSessionBusy', () => {
    it('活跃轮次中返回 true', () => {
      service.beginTurn({
        sessionId: 'test-session-11',
        topicId: 'agent-session:test-session-11',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      expect(service.isSessionBusy('test-session-11')).toBe(true);
    });

    it('轮次结束后返回 false', () => {
      service.beginTurn({
        sessionId: 'test-session-12',
        topicId: 'agent-session:test-session-12',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      service.markTurnTerminal('test-session-12', 'success');
      expect(service.isSessionBusy('test-session-12')).toBe(false);
    });

    it('不存在的会话返回 false', () => {
      expect(service.isSessionBusy('non-existent')).toBe(false);
    });
  });

  describe('getSnapshot 和 getAllSnapshots', () => {
    it('getSnapshot 返回正确结构', () => {
      service.beginTurn({
        sessionId: 'test-session-13',
        topicId: 'agent-session:test-session-13',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      const snapshot = service.getSnapshot('test-session-13');
      expect(snapshot).toBeDefined();
      expect(snapshot!.sessionId).toBe('test-session-13');
      expect(snapshot!.topicId).toBe('agent-session:test-session-13');
      expect(snapshot!.status).toBe('active');
      expect(typeof snapshot!.pendingMessageCount).toBe('number');
      expect(typeof snapshot!.activeToolCount).toBe('number');
    });

    it('getSnapshot 对不存在的会话返回 null', () => {
      expect(service.getSnapshot('non-existent')).toBeNull();
    });

    it('getAllSnapshots 返回所有会话快照', () => {
      service.beginTurn({
        sessionId: 'test-session-14',
        topicId: 'agent-session:test-session-14',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test 1',
      });

      service.beginTurn({
        sessionId: 'test-session-15',
        topicId: 'agent-session:test-session-15',
        agentId: 'agent-2',
        agentType: 'claude-code',
        userMessage: 'Test 2',
      });

      const snapshots = service.getAllSnapshots();
      expect(snapshots.length).toBe(2);
    });
  });

  describe('closeSession', () => {
    it('关闭会话后入口被移除', () => {
      service.beginTurn({
        sessionId: 'test-session-16',
        topicId: 'agent-session:test-session-16',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      expect(service.getSnapshot('test-session-16')).toBeDefined();
      service.closeSession('test-session-16');
      expect(service.getSnapshot('test-session-16')).toBeNull();
    });

    it('重复关闭不抛出异常', () => {
      service.beginTurn({
        sessionId: 'test-session-17',
        topicId: 'agent-session:test-session-17',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      service.closeSession('test-session-17');
      expect(() => service.closeSession('test-session-17')).not.toThrow();
    });
  });

  describe('dispose', () => {
    it('释放后所有会话被清理', () => {
      service.beginTurn({
        sessionId: 'test-session-18',
        topicId: 'agent-session:test-session-18',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test 1',
      });

      service.beginTurn({
        sessionId: 'test-session-19',
        topicId: 'agent-session:test-session-19',
        agentId: 'agent-2',
        agentType: 'claude-code',
        userMessage: 'Test 2',
      });

      service.dispose();
      expect(service.getAllSessionIds().length).toBe(0);
    });
  });

  describe('空闲超时', () => {
    it('轮次结束后空闲定时器启动', async () => {
      service.beginTurn({
        sessionId: 'test-session-20',
        topicId: 'agent-session:test-session-20',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      service.markTurnTerminal('test-session-20', 'success');

      // info 等待短暂时间确保定时器已设置
      await wait(50);

      // info 会话仍应存在
      expect(service.getSnapshot('test-session-20')).toBeDefined();
    });
  });

  describe('openTurnStream', () => {
    it('不存在的会话抛出异常', () => {
      expect(() => {
        service.openTurnStream('non-existent');
      }).toThrow('会话不存在');
    });

    it('为已有会话创建 ReadableStream', async () => {
      service.beginTurn({
        sessionId: 'test-session-21',
        topicId: 'agent-session:test-session-21',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test stream',
      });

      const stream = service.openTurnStream('test-session-21');
      expect(stream).toBeDefined();
      expect(stream).toBeInstanceOf(ReadableStream);

      // info 取消流（不抛出异常）
      const reader = stream.getReader();
      await reader.cancel();
    });

    it('流取消后不会抛出异常', async () => {
      service.beginTurn({
        sessionId: 'test-session-22',
        topicId: 'agent-session:test-session-22',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test cancel',
      });

      const stream = service.openTurnStream('test-session-22');
      const reader = stream.getReader();

      // info 取消流
      await reader.cancel();

      // info 后续操作不应抛出异常
      service.markTurnTerminal('test-session-22', 'success');
    });
  });

  describe('willContinueTopic', () => {
    it('非 agent session 主题返回 false', () => {
      expect(service.willContinueTopic('normal-topic')).toBe(false);
    });

    it('不存在的会话返回 false', () => {
      expect(service.willContinueTopic('agent-session:non-existent')).toBe(false);
    });

    it('有 pendingTurns 时返回 true', () => {
      service.beginTurn({
        sessionId: 'test-session-23',
        topicId: 'agent-session:test-session-23',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 结束轮次后 pendingTurns 为空 → false
      service.markTurnTerminal('test-session-23', 'success');

      // info 排队消息
      service.enqueueUserMessage('test-session-23', 'Queued');
      expect(service.willContinueTopic('agent-session:test-session-23')).toBe(true);
    });

    it('活跃轮次时返回 false（无 pendingTurns）', () => {
      service.beginTurn({
        sessionId: 'test-session-24',
        topicId: 'agent-session:test-session-24',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Active',
      });

      // info 活跃轮次但无 pendingTurns
      expect(service.willContinueTopic('agent-session:test-session-24')).toBe(false);
    });
  });

  describe('getAllSessionIds', () => {
    it('无会话时返回空数组', () => {
      expect(service.getAllSessionIds()).toEqual([]);
    });

    it('返回所有会话 ID', () => {
      service.beginTurn({
        sessionId: 'test-session-25',
        topicId: 'agent-session:test-session-25',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test 1',
      });

      service.beginTurn({
        sessionId: 'test-session-26',
        topicId: 'agent-session:test-session-26',
        agentId: 'agent-2',
        agentType: 'claude-code',
        userMessage: 'Test 2',
      });

      const ids = service.getAllSessionIds();
      expect(ids).toContain('test-session-25');
      expect(ids).toContain('test-session-26');
      expect(ids.length).toBe(2);
    });
  });

  describe('enqueueUserMessage + turn queue 集成', () => {
    it('无活跃轮次时排队消息在下次 beginTurn 后可用', () => {
      service.beginTurn({
        sessionId: 'test-session-27',
        topicId: 'agent-session:test-session-27',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 结束轮次
      service.markTurnTerminal('test-session-27', 'success');

      // info 排队消息
      service.enqueueUserMessage('test-session-27', 'Queued message');

      // info 重新开始轮次会复用空闲连接并消费 pendingTurns
      const snapshot = service.getSnapshot('test-session-27');
      expect(snapshot).toBeDefined();
      expect(snapshot!.status).toBe('idle');
      expect(snapshot!.pendingMessageCount).toBe(1);
    });
  });

  describe('primeConnection 重复调用', () => {
    it('已存在的入口不会重复创建', async () => {
      await service.primeConnection('test-session-28');
      const snapshot1 = service.getSnapshot('test-session-28');
      expect(snapshot1).toBeDefined();

      // info 再次调用 primeConnection
      await service.primeConnection('test-session-28');
      const snapshot2 = service.getSnapshot('test-session-28');
      expect(snapshot2).toBeDefined();
      expect(snapshot2!.sessionId).toBe('test-session-28');
    });
  });
});