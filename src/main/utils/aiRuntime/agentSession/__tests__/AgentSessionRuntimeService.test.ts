// info AgentSessionRuntimeService 测试
// info 测试会话生命周期管理、轮次管理、空闲超时等功能

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
  // info pathScanner 等依赖链上的模块需要 dynamicLogCreate
  dynamicLogCreate: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// info Mock electron-store（ESM 模块，jest 无法直接转换）
// info 返回空对象存储，避免持久化逻辑干扰单元测试
jest.mock('electron-store', () => {
  return jest.fn().mockImplementation(() => ({
    get: () => ({}),
    set: () => undefined,
  }));
});

// info 模拟 @anthropic-ai/claude-agent-sdk（ESM 模块，jest 无法直接转换）
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: jest.fn(),
}));

// info Mock StreamManager 单例（避免加载完整 stream 模块链）
const mockStreamManager = {
  broadcastChunk: jest.fn(),
  broadcastDone: jest.fn().mockResolvedValue(undefined),
  broadcastError: jest.fn().mockResolvedValue(undefined),
  broadcastPaused: jest.fn().mockResolvedValue(undefined),
  abort: jest.fn(),
};

// info Mock queryOptions，阻断 import 链
// info 真实 queryOptions → settingsBuilder → 工具注册 → 主进程模块，jest 无法完整加载
jest.mock('../../runtimes/claudeCode/queryOptions', () => ({
  cleanupSession: jest.fn(),
}));

jest.mock('../../core/stream', () => ({
  getStreamManager: jest.fn(() => mockStreamManager),
}));

// info 捕获驱动构造时的回调配置（onChunk/onDone/onError）
// info 用于在测试中模拟驱动事件，验证 handleRuntimeEvent 的广播行为
const mockDriverConfigRef: {
  onChunk?: (chunk: unknown) => void;
  onDone?: () => void;
  onError?: (error: Error) => void;
  onEvent?: (runtimeEvent: unknown) => void;
} = {};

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
    ClaudeCodeRuntimeDriver: jest.fn().mockImplementation((config: unknown) => {
      // info 捕获驱动配置中的回调函数
      const cfg = config as Record<string, unknown>;
      mockDriverConfigRef.onChunk = cfg.onChunk as ((chunk: unknown) => void) | undefined;
      mockDriverConfigRef.onDone = cfg.onDone as (() => void) | undefined;
      mockDriverConfigRef.onError = cfg.onError as ((error: Error) => void) | undefined;
      mockDriverConfigRef.onEvent = cfg.onEvent as ((runtimeEvent: unknown) => void) | undefined;
      return mockDriver;
    }),
    RuntimeState: 'idle',
  };
});

// info 模拟 agentSessionWarmup（避免动态导入 settingsBuilder 的 ESM 问题）
jest.mock('../../runtimes/claudeCode/agentSessionWarmup', () => ({
  buildClaudeCodeQueryRequestForAgentSession: jest.fn().mockResolvedValue({
    sdkOptions: {
      cwd: '/test',
      model: 'test-model',
      permissionMode: 'default',
    },
    routeFacts: { routing: 'external-cli' },
    credentialsFingerprint: 'test-fingerprint',
  }),
}));

// info 模拟 SQLite 持久化后端（阻断 Knex/better-sqlite3 原生模块依赖链）
// info 内存实现替代，仅覆盖 resumeToken 与 boot reconcile 所需方法
jest.mock('../persistence/AgentSessionSqliteBackend', () => {
  const mockService = {
    getLastRuntimeResumeToken: jest.fn().mockResolvedValue(null),
    updateLatestMessageToken: jest.fn().mockResolvedValue(undefined),
    clearRuntimeResumeToken: jest.fn().mockResolvedValue(undefined),
    reconcileCrashOrphaned: jest.fn().mockResolvedValue(0),
  };
  return {
    AgentSessionSqliteBackend: jest.fn().mockImplementation(() => ({})),
    getAgentSessionMessageService: jest.fn(() => mockService),
  };
});

// info 模拟插件 dsh 投影（阻断 pluginRuntimeService → electron/openclaw store 依赖链）
jest.mock('../../ide/plugins/pluginDshProjection', () => ({
  collectDshSkillDirs: jest.fn().mockResolvedValue([]),
  collectDshSkillDirsFromState: jest.fn().mockReturnValue([]),
}));

import {
  AgentSessionRuntimeService,
  reconcileSnapshotModel,
  type SnapshotModel,
} from '../AgentSessionRuntimeService';
import { buildClaudeCodeQueryRequestForAgentSession } from '../../runtimes/claudeCode/agentSessionWarmup';
import { ClaudeCodeRuntimeDriver } from '../../runtimes/claudeCode/ClaudeCodeRuntimeDriver';

// info 辅助函数：等待指定毫秒
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('AgentSessionRuntimeService', () => {
  let service: AgentSessionRuntimeService;

  beforeEach(() => {
    service = new AgentSessionRuntimeService();
    // info 清理 StreamManager mock 调用记录（保留实现）
    mockStreamManager.broadcastChunk.mockClear();
    mockStreamManager.broadcastDone.mockClear();
    mockStreamManager.broadcastError.mockClear();
    mockStreamManager.broadcastPaused.mockClear();
    mockStreamManager.abort.mockClear();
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

    it('携带 skills 时缓存到 entry 供 connectDriver 注入', () => {
      service.beginTurn({
        sessionId: 'test-session-skills',
        topicId: 'agent-session:test-session-skills',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 携带技能白名单排队消息
      service.enqueueUserMessage('test-session-skills', 'Use skill', [
        'skill-a',
        'skill-b',
      ]);

      // info skills 已缓存到 entry（内部 entries 访问）
      const internals = service as unknown as {
        entries: Map<string, { skills?: string[] }>;
      };
      expect(internals.entries.get('test-session-skills')?.skills).toEqual([
        'skill-a',
        'skill-b',
      ]);
    });

    it('空 skills 不覆盖已有白名单', () => {
      service.beginTurn({
        sessionId: 'test-session-skills-keep',
        topicId: 'agent-session:test-session-skills-keep',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 先携带 skills
      service.enqueueUserMessage('test-session-skills-keep', 'A', ['keep-a']);
      // info 空 skills 排队消息不覆盖
      service.enqueueUserMessage('test-session-skills-keep', 'B');

      const internals = service as unknown as {
        entries: Map<string, { skills?: string[] }>;
      };
      expect(internals.entries.get('test-session-skills-keep')?.skills).toEqual([
        'keep-a',
      ]);
    });

    it('携带 cwd 时缓存到 entry 供 connectDriver 注入', () => {
      service.beginTurn({
        sessionId: 'test-session-cwd',
        topicId: 'agent-session:test-session-cwd',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 携带参考项目路径排队消息
      service.enqueueUserMessage('test-session-cwd', 'Use project', [], '/project/alpha');

      const internals = service as unknown as {
        entries: Map<string, { cwd?: string }>;
      };
      expect(internals.entries.get('test-session-cwd')?.cwd).toBe('/project/alpha');
    });

    it('空 cwd 不覆盖已有参考路径', () => {
      service.beginTurn({
        sessionId: 'test-session-cwd-keep',
        topicId: 'agent-session:test-session-cwd-keep',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      // info 先携带 cwd
      service.enqueueUserMessage('test-session-cwd-keep', 'A', [], '/project/beta');
      // info 空 cwd 排队消息不覆盖
      service.enqueueUserMessage('test-session-cwd-keep', 'B');

      const internals = service as unknown as {
        entries: Map<string, { cwd?: string }>;
      };
      expect(internals.entries.get('test-session-cwd-keep')?.cwd).toBe('/project/beta');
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

  // info P0-B: abortPendingTurn 测试 - 由 StreamManager.abort 委托调用
  describe('abortPendingTurn', () => {
    it('清空 pendingTurns 队列', () => {
      // info 创建会话并入队消息
      service.beginTurn({
        sessionId: 'test-session-abort-1',
        topicId: 'agent-session:test-session-abort-1',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'first',
      });
      service.enqueueUserMessage('test-session-abort-1', 'second');
      service.enqueueUserMessage('test-session-abort-1', 'third');

      // info 队列非空时 isSessionBusy 为 true
      expect(service.isSessionBusy('test-session-abort-1')).toBe(true);

      // info 中止 pendingTurns
      service.abortPendingTurn('test-session-abort-1', 'user-requested');

      // info 队列已清空
      const snapshot = service.getSnapshot('test-session-abort-1');
      expect(snapshot?.pendingMessageCount).toBe(0);
    });

    it('无 pendingTurns 时 no-op', () => {
      service.beginTurn({
        sessionId: 'test-session-abort-2',
        topicId: 'agent-session:test-session-abort-2',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'only',
      });

      // info 无 pendingTurns 时调用不应抛出
      expect(() =>
        service.abortPendingTurn('test-session-abort-2', 'user-requested'),
      ).not.toThrow();
    });

    it('不存在的会话 no-op', () => {
      expect(() =>
        service.abortPendingTurn('non-existent', 'user-requested'),
      ).not.toThrow();
    });

    it('保留当前轮次（仅清空队列）', () => {
      service.beginTurn({
        sessionId: 'test-session-abort-3',
        topicId: 'agent-session:test-session-abort-3',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'current',
      });
      service.enqueueUserMessage('test-session-abort-3', 'queued');

      service.abortPendingTurn('test-session-abort-3', 'user-requested');

      // info 当前轮次仍存在（pendingTurns 清空但 currentTurn 保留）
      const snapshot = service.getSnapshot('test-session-abort-3');
      expect(snapshot).not.toBeNull();
      expect(snapshot?.pendingMessageCount).toBe(0);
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

  // info 断裂点1.3: connectDriver 构建完整 sdkOptions
  describe('断裂点1.3: connectDriver 调用 buildClaudeCodeQueryRequestForAgentSession', () => {
    // info 辅助函数：获取 mock 的 buildClaudeCodeQueryRequestForAgentSession
    const getMockBuild = (): jest.Mock => {
      return buildClaudeCodeQueryRequestForAgentSession as jest.Mock;
    };

    // info 辅助函数：获取最新 mock driver 实例
    const getLatestMockDriver = (): {
      connect: jest.Mock;
    } | undefined => {
      const MockCtor = ClaudeCodeRuntimeDriver as jest.Mock;
      const results = MockCtor.mock.results;
      return results.length > 0
        ? (results[results.length - 1].value as { connect: jest.Mock })
        : undefined;
    };

    beforeEach(() => {
      // info 重置 mock 并设置默认返回值
      const mockBuild = getMockBuild();
      mockBuild.mockReset();
      mockBuild.mockResolvedValue({
        sdkOptions: {
          cwd: '/test',
          model: 'test-model',
          permissionMode: 'default',
        },
        routeFacts: { routing: 'external-cli' },
        credentialsFingerprint: 'test-fingerprint',
      });

      // info 清理共享 mock driver 的 connect 调用历史，隔离每个测试
      const MockCtor = ClaudeCodeRuntimeDriver as jest.Mock;
      if (MockCtor.mock.results.length > 0) {
        const mockDriver = MockCtor.mock.results[0].value as {
          connect: jest.Mock;
        };
        mockDriver.connect.mockClear();
      }
    });

    it('connectDriver 调用 buildClaudeCodeQueryRequestForAgentSession 构建选项', async () => {
      const mockBuild = getMockBuild();

      await service.primeConnection('test-session-fix-1');

      // info 验证 buildClaudeCodeQueryRequestForAgentSession 被调用
      expect(mockBuild).toHaveBeenCalledTimes(1);
      const callArgs = mockBuild.mock.calls[0][0];
      expect(callArgs.sessionId).toBe('test-session-fix-1');
      expect(callArgs.permissionMode).toBeDefined();
      expect(callArgs.cwd).toBeDefined();
    });

    it('connectDriver 将 entry.skills 注入 buildClaudeCodeQueryRequestForAgentSession', async () => {
      const mockBuild = getMockBuild();

      // info 先开始轮次并携带 skills
      service.beginTurn({
        sessionId: 'test-session-fix-skills',
        topicId: 'agent-session:test-session-fix-skills',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });
      service.enqueueUserMessage('test-session-fix-skills', 'Use skill', [
        'skill-x',
      ]);

      // info 触发连接（primeConnection 复用 beginTurn 创建的 entry 并连接）
      await service.primeConnection('test-session-fix-skills');

      // info 验证 skills 传入 buildClaudeCodeQueryRequestForAgentSession
      expect(mockBuild).toHaveBeenCalled();
      const callArgs = mockBuild.mock.calls[mockBuild.mock.calls.length - 1][0];
      expect(callArgs.skills).toEqual(['skill-x']);
    });

    it('driver.connect 收到 buildClaudeCodeQueryRequestForAgentSession 返回的 sdkOptions', async () => {
      const mockBuild = getMockBuild();

      // info 设置包含完整字段的 sdkOptions
      const fullSdkOptions = {
        cwd: '/project',
        model: 'claude-sonnet-4',
        permissionMode: 'plan',
        canUseTool: jest.fn(),
        hooks: { PreToolUse: [] },
        mcpServers: { 'test-mcp': { type: 'stdio', command: 'test' } },
        systemPrompt: 'test system prompt',
        env: { ANTHROPIC_API_KEY: 'test-key' },
      };
      mockBuild.mockResolvedValueOnce({
        sdkOptions: fullSdkOptions,
        routeFacts: { routing: 'direct' },
        credentialsFingerprint: 'test-fp',
      });

      await service.primeConnection('test-session-fix-2');

      // info 验证 driver.connect 收到完整 sdkOptions（非硬编码）
      const mockDriver = getLatestMockDriver();
      expect(mockDriver).toBeDefined();
      expect(mockDriver!.connect).toHaveBeenCalledWith(fullSdkOptions);
    });

    it('sdkOptions 包含 canUseTool/hooks/mcpServers/systemPrompt/env 字段', async () => {
      const mockBuild = getMockBuild();

      const fullSdkOptions = {
        cwd: '/project',
        model: 'test-model',
        permissionMode: 'plan',
        canUseTool: jest.fn(),
        hooks: {},
        mcpServers: {},
        systemPrompt: 'prompt',
        env: { KEY: 'val' },
      };
      mockBuild.mockResolvedValueOnce({
        sdkOptions: fullSdkOptions,
        routeFacts: { routing: 'direct' },
        credentialsFingerprint: 'fp',
      });

      await service.primeConnection('test-session-fix-3');

      const mockDriver = getLatestMockDriver();
      const connectArgs = mockDriver!.connect.mock.calls[0][0];
      expect(connectArgs).toHaveProperty('canUseTool');
      expect(connectArgs).toHaveProperty('hooks');
      expect(connectArgs).toHaveProperty('mcpServers');
      expect(connectArgs).toHaveProperty('systemPrompt');
      expect(connectArgs).toHaveProperty('env');
      expect(connectArgs).toHaveProperty('model');
      expect(connectArgs).toHaveProperty('cwd');
      expect(connectArgs).toHaveProperty('permissionMode');
    });

    it('sdkOptions 不再硬编码 model 为 claude-sonnet-4-20250514', async () => {
      const mockBuild = getMockBuild();

      // info 返回非默认模型
      mockBuild.mockResolvedValueOnce({
        sdkOptions: {
          cwd: '/project',
          model: 'custom-model-id',
          permissionMode: 'plan',
        },
        routeFacts: { routing: 'direct' },
        credentialsFingerprint: 'fp',
      });

      await service.primeConnection('test-session-fix-4');

      const mockDriver = getLatestMockDriver();
      const connectArgs = mockDriver!.connect.mock.calls[0][0];
      // info 模型应来自 buildClaudeCodeQueryRequestForAgentSession，不是硬编码
      expect(connectArgs.model).toBe('custom-model-id');
      expect(connectArgs.model).not.toBe('claude-sonnet-4-20250514');
    });
  });

  // info 断裂点4.1: enqueueUserMessage 调用 connection.redirect
  // info 验证活跃轮次中 enqueueUserMessage 通过 connection.redirect 注入 steer
  // info redirect 失败（带附件/无连接）时回退到 pendingTurns
  describe('断裂点4.1: enqueueUserMessage 调用 connection.redirect', () => {
    // info 辅助函数：获取最新 mock driver 实例
    const getLatestMockDriver = (): {
      redirect: jest.Mock;
      connect: jest.Mock;
    } | undefined => {
      const MockCtor = ClaudeCodeRuntimeDriver as jest.Mock;
      const results = MockCtor.mock.results;
      return results.length > 0
        ? (results[results.length - 1].value as {
            redirect: jest.Mock;
            connect: jest.Mock;
          })
        : undefined;
    };

    it('活跃轮次中 redirect 成功时不进入 pendingTurns', async () => {
      await service.primeConnection('test-session-4-1a');

      const mockDriver = getLatestMockDriver();
      expect(mockDriver).toBeDefined();
      // info 设置 redirect 返回 true（消息已暂存待注入）
      mockDriver!.redirect.mockClear();
      mockDriver!.redirect.mockReturnValue(true);

      service.beginTurn({
        sessionId: 'test-session-4-1a',
        topicId: 'agent-session:test-session-4-1a',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      service.enqueueUserMessage('test-session-4-1a', 'Steer message');

      // info 验证 redirect 被调用，且参数包含 systemReminder
      expect(mockDriver!.redirect).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Steer message',
          systemReminder: true,
        }),
      );

      // info 验证消息未进入 pendingTurns
      const snapshot = service.getSnapshot('test-session-4-1a');
      expect(snapshot).toBeDefined();
      expect(snapshot!.pendingMessageCount).toBe(0);
    });

    it('活跃轮次中 redirect 失败时回退到 pendingTurns', async () => {
      await service.primeConnection('test-session-4-1b');

      const mockDriver = getLatestMockDriver();
      expect(mockDriver).toBeDefined();
      // info redirect 返回 false（模拟带附件或无活跃 query）
      mockDriver!.redirect.mockClear();
      mockDriver!.redirect.mockReturnValue(false);

      service.beginTurn({
        sessionId: 'test-session-4-1b',
        topicId: 'agent-session:test-session-4-1b',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      service.enqueueUserMessage('test-session-4-1b', 'Steer message');

      // info 验证 redirect 被调用
      expect(mockDriver!.redirect).toHaveBeenCalled();

      // info 验证消息进入 pendingTurns（redirect 失败回退）
      const snapshot = service.getSnapshot('test-session-4-1b');
      expect(snapshot).toBeDefined();
      expect(snapshot!.pendingMessageCount).toBe(1);
    });

    it('活跃轮次中无连接时回退到 pendingTurns', () => {
      // info 不调用 primeConnection，entry.connection 为 null
      service.beginTurn({
        sessionId: 'test-session-4-1c',
        topicId: 'agent-session:test-session-4-1c',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'First',
      });

      service.enqueueUserMessage('test-session-4-1c', 'Steer message');

      // info 验证消息进入 pendingTurns（无连接时无法 redirect）
      const snapshot = service.getSnapshot('test-session-4-1c');
      expect(snapshot).toBeDefined();
      expect(snapshot!.pendingMessageCount).toBe(1);
    });
  });

  // info 断裂点 7.NEW.4: rebuild 后自动重连
  // info 验证 closeFailedPolicyUpdateConnection 关闭连接后，若会话仍活跃则自动重连
  describe('断裂点 7.NEW.4: rebuild 后自动重连', () => {
    // info 辅助函数：获取 mock 的 buildClaudeCodeQueryRequestForAgentSession
    const getMockBuild = (): jest.Mock =>
      buildClaudeCodeQueryRequestForAgentSession as jest.Mock;

    beforeEach(() => {
      // info 重置 mock 并设置默认返回值
      const mockBuild = getMockBuild();
      mockBuild.mockReset();
      mockBuild.mockResolvedValue({
        sdkOptions: {
          cwd: '/test',
          model: 'test-model',
          permissionMode: 'default',
        },
        routeFacts: { routing: 'external-cli' },
        credentialsFingerprint: 'test-fingerprint',
      });
    });

    // info 测试用例 1: 活跃会话（有 currentTurn）rebuild 后自动重连
    it('活跃会话（有 currentTurn）rebuild 后自动重连', async () => {
      const mockBuild = getMockBuild();

      // info 建立连接
      await service.primeConnection('session-rebuild-1');

      // info 创建活跃轮次
      service.beginTurn({
        sessionId: 'session-rebuild-1',
        topicId: 'agent-session:session-rebuild-1',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info 清除调用记录（primeConnection 已调用一次）
      mockBuild.mockClear();

      // info 关闭连接（模拟 reconcile 返回 rebuild）
      await service.closeFailedPolicyUpdateConnection('session-rebuild-1');

      // info 验证重连：buildClaudeCodeQueryRequestForAgentSession 被再次调用
      expect(mockBuild).toHaveBeenCalledTimes(1);
    });

    // info 测试用例 2: 活跃会话（有 pendingTurns）rebuild 后自动重连
    it('活跃会话（有 pendingTurns）rebuild 后自动重连', async () => {
      const mockBuild = getMockBuild();

      await service.primeConnection('session-rebuild-2');

      // info 加入 pendingTurns（无活跃轮次时直接进入队列）
      service.enqueueUserMessage('session-rebuild-2', 'pending message');

      mockBuild.mockClear();

      await service.closeFailedPolicyUpdateConnection('session-rebuild-2');

      // info 验证重连
      expect(mockBuild).toHaveBeenCalledTimes(1);
    });

    // info 测试用例 3: 非活跃会话 rebuild 后不重连
    it('非活跃会话 rebuild 后不重连', async () => {
      const mockBuild = getMockBuild();

      await service.primeConnection('session-rebuild-3');

      // info 不创建轮次，不加入 pendingTurns
      mockBuild.mockClear();

      await service.closeFailedPolicyUpdateConnection('session-rebuild-3');

      // info 验证不重连
      expect(mockBuild).not.toHaveBeenCalled();
    });

    // info 测试用例 4: 重连失败不崩溃
    it('重连失败不崩溃', async () => {
      const mockBuild = getMockBuild();

      await service.primeConnection('session-rebuild-4');

      service.beginTurn({
        sessionId: 'session-rebuild-4',
        topicId: 'agent-session:session-rebuild-4',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info 模拟 buildClaudeCodeQueryRequestForAgentSession 失败
      mockBuild.mockRejectedValueOnce(new Error('connect failed'));

      // info 不应抛出异常
      await expect(
        service.closeFailedPolicyUpdateConnection('session-rebuild-4'),
      ).resolves.not.toThrow();
    });

    // info 测试用例 5: 重连后会话入口仍然存在
    it('重连后会话入口仍然存在', async () => {
      await service.primeConnection('session-rebuild-5');

      service.beginTurn({
        sessionId: 'session-rebuild-5',
        topicId: 'agent-session:session-rebuild-5',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      await service.closeFailedPolicyUpdateConnection('session-rebuild-5');

      // info 验证会话入口仍然存在
      expect(service.getSnapshot('session-rebuild-5')).not.toBeNull();
    });
  });

  // info StreamManager 广播集成测试
  // info 验证 handleRuntimeEvent 通过 StreamManager 广播 chunk/done/error 事件
  // info 验证 closeSession 通过 StreamManager.abort 清理流
  describe('StreamManager 广播集成', () => {
    // info 辅助函数：获取最新捕获的驱动回调配置
    const getCapturedConfig = (): {
      onChunk: (chunk: unknown) => void;
      onDone: () => void;
      onError: (error: Error) => void;
    } => {
      if (!mockDriverConfigRef.onChunk || !mockDriverConfigRef.onDone || !mockDriverConfigRef.onError) {
        throw new Error('驱动回调配置未捕获');
      }
      return {
        onChunk: mockDriverConfigRef.onChunk,
        onDone: mockDriverConfigRef.onDone,
        onError: mockDriverConfigRef.onError,
      };
    };

    it('chunk 事件通过 StreamManager.broadcastChunk 广播', async () => {
      const sessionId = 'stream-chunk-test';
      await service.primeConnection(sessionId);

      const { turnId } = service.beginTurn({
        sessionId,
        topicId: `agent-session:${sessionId}`,
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test chunk',
      });

      const config = getCapturedConfig();

      // info 模拟驱动推送 text-delta chunk
      config.onChunk({ type: 'text-delta', delta: 'hello' });

      // info 等待事件循环处理
      await wait(10);

      // info 验证 broadcastChunk 被调用
      expect(mockStreamManager.broadcastChunk).toHaveBeenCalledTimes(1);
      expect(mockStreamManager.broadcastChunk).toHaveBeenCalledWith(
        `agent-session:${sessionId}`,
        `agent-turn-${turnId}`,
        expect.objectContaining({
          topicId: `agent-session:${sessionId}`,
          executionId: `agent-turn-${turnId}`,
          chunk: expect.objectContaining({
            type: 'text-delta',
            content: 'hello',
          }),
        }),
      );
    });

    it('turn-complete 事件通过 StreamManager.broadcastDone 广播', async () => {
      const sessionId = 'stream-done-test';
      await service.primeConnection(sessionId);

      service.beginTurn({
        sessionId,
        topicId: `agent-session:${sessionId}`,
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test done',
      });

      const config = getCapturedConfig();

      // info 模拟驱动推送 turn-complete
      config.onDone();

      // info 等待事件循环处理（broadcastDone 是异步的）
      await wait(10);

      // info 验证 broadcastDone 被调用
      expect(mockStreamManager.broadcastDone).toHaveBeenCalledTimes(1);
      const callArgs = mockStreamManager.broadcastDone.mock.calls[0];
      expect(callArgs[0]).toBe(`agent-session:${sessionId}`);
      expect(callArgs[1]).toHaveProperty('topicId', `agent-session:${sessionId}`);
      expect(callArgs[1]).toHaveProperty('executionId');
    });

    it('error 事件通过 StreamManager.broadcastError 广播', async () => {
      const sessionId = 'stream-error-test';
      await service.primeConnection(sessionId);

      service.beginTurn({
        sessionId,
        topicId: `agent-session:${sessionId}`,
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test error',
      });

      const config = getCapturedConfig();

      // info 模拟驱动推送错误
      const testError = new Error('runtime test error');
      config.onError(testError);

      // info 等待事件循环处理（broadcastError 是异步的）
      await wait(10);

      // info 验证 broadcastError 被调用
      expect(mockStreamManager.broadcastError).toHaveBeenCalledTimes(1);
      const callArgs = mockStreamManager.broadcastError.mock.calls[0];
      expect(callArgs[0]).toBe(`agent-session:${sessionId}`);
      expect(callArgs[1]).toHaveProperty('topicId', `agent-session:${sessionId}`);
      expect(callArgs[1]).toHaveProperty('error', testError);
    });

    it('closeSession 通过 StreamManager.abort 清理流', async () => {
      const sessionId = 'stream-close-test';
      await service.primeConnection(sessionId);

      service.beginTurn({
        sessionId,
        topicId: `agent-session:${sessionId}`,
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test close',
      });

      // info 关闭会话
      service.closeSession(sessionId);

      // info 验证 abort 被调用，且 topicId 正确
      expect(mockStreamManager.abort).toHaveBeenCalledTimes(1);
      expect(mockStreamManager.abort).toHaveBeenCalledWith(
        `agent-session:${sessionId}`,
        'session-closed',
      );
    });

    it('不支持的 chunk 类型不触发 broadcastChunk', async () => {
      const sessionId = 'stream-skip-test';
      await service.primeConnection(sessionId);

      service.beginTurn({
        sessionId,
        topicId: `agent-session:${sessionId}`,
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test skip',
      });

      const config = getCapturedConfig();

      // info 模拟驱动推送不支持的 chunk 类型（reasoning-start）
      config.onChunk({ type: 'reasoning-start' });

      // info 等待事件循环处理
      await wait(10);

      // info 验证 broadcastChunk 未被调用（转换返回 null）
      expect(mockStreamManager.broadcastChunk).not.toHaveBeenCalled();
    });
  });

  // info P2-E: reconcileSnapshotModel 纯函数测试
  // info 验证快照模型对账逻辑：模型一致时返回原快照，模型变更时返回更新后的快照
  describe('P2-E: reconcileSnapshotModel 纯函数', () => {
    it('快照不存在时返回 undefined', () => {
      const result = reconcileSnapshotModel(undefined, 'model-1');
      expect(result).toBeUndefined();
    });

    it('模型一致时返回原快照对象（引用相等）', () => {
      const snapshot: SnapshotModel = { modelId: 'model-1', modelName: 'Model One' };
      const result = reconcileSnapshotModel(snapshot, 'model-1');
      expect(result).toBe(snapshot);
    });

    it('模型变更时返回更新后的快照', () => {
      const snapshot: SnapshotModel = { modelId: 'old-model', modelName: 'Old' };
      const result = reconcileSnapshotModel(snapshot, 'new-model', 'New Model');
      expect(result).toBeDefined();
      expect(result?.modelId).toBe('new-model');
      expect(result?.modelName).toBe('New Model');
    });

    it('模型变更且未提供 modelName 时用 modelId 作为名称', () => {
      const snapshot: SnapshotModel = { modelId: 'old-model' };
      const result = reconcileSnapshotModel(snapshot, 'new-model');
      expect(result?.modelId).toBe('new-model');
      expect(result?.modelName).toBe('new-model');
    });

    it('currentModelId 为 undefined 时视为变更，返回 undefined modelId', () => {
      const snapshot: SnapshotModel = { modelId: 'old-model', modelName: 'Old' };
      const result = reconcileSnapshotModel(snapshot, undefined);
      expect(result?.modelId).toBeUndefined();
      expect(result?.modelName).toBeUndefined();
    });

    it('快照 modelId 为 undefined 且 currentModelId 也为 undefined 时视为一致', () => {
      const snapshot: SnapshotModel = { modelId: undefined };
      const result = reconcileSnapshotModel(snapshot, undefined);
      expect(result).toBe(snapshot);
    });
  });

  // info P2-E: reconcileEntrySnapshotModel 实例方法测试
  // info 验证服务层方法正确对账 entry 的 connectionTarget.modelId
  describe('P2-E: reconcileEntrySnapshotModel 实例方法', () => {
    it('会话不存在时返回 false', () => {
      const result = service.reconcileEntrySnapshotModel('non-existent', 'model-1');
      expect(result).toBe(false);
    });

    it('entry 无 connectionTarget 时返回 false', async () => {
      // info primeConnection 创建的入口初始无 connectionTarget
      await service.primeConnection('recon-1');
      const result = service.reconcileEntrySnapshotModel('recon-1', 'model-1');
      expect(result).toBe(false);
    });

    it('模型一致时返回 false（无需更新）', () => {
      service.beginTurn({
        sessionId: 'recon-2',
        topicId: 'agent-session:recon-2',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info beginTurn 设置 connectionTarget.modelId 为 undefined
      // info 对账 undefined vs undefined 一致，返回 false
      const result = service.reconcileEntrySnapshotModel('recon-2', undefined);
      expect(result).toBe(false);
    });

    it('模型变更时返回 true 并更新 connectionTarget', () => {
      service.beginTurn({
        sessionId: 'recon-3',
        topicId: 'agent-session:recon-3',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info beginTurn 后 connectionTarget.modelId 为 undefined
      // info 对账 undefined vs 'new-model' 视为变更
      const result = service.reconcileEntrySnapshotModel(
        'recon-3',
        'new-model',
        'New Model',
      );
      expect(result).toBe(true);
    });

    it('模型变更后再次对账一致时返回 false', () => {
      service.beginTurn({
        sessionId: 'recon-4',
        topicId: 'agent-session:recon-4',
        agentId: 'agent-1',
        agentType: 'claude-code',
        userMessage: 'Test',
      });

      // info 第一次对账：undefined -> 'stable-model'（变更）
      expect(
        service.reconcileEntrySnapshotModel('recon-4', 'stable-model'),
      ).toBe(true);

      // info 第二次对账：'stable-model' vs 'stable-model'（一致）
      expect(
        service.reconcileEntrySnapshotModel('recon-4', 'stable-model'),
      ).toBe(false);
    });
  });
});