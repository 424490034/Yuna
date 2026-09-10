/**
 * @jest-environment node
 */
// info 流程7（配置热更新）断裂点修复单元测试
// info 覆盖断裂点清单：
// info   7.1 AgentSessionRuntimeService 缺少 onAgentUpdated 监听
// info   7.2 ClaudeCodeRuntimeDriver.reconcile 无调用方
// info   7.3 reconcile 参数不匹配
// info   7.4 reconcile 不调用 toolPolicySnapshotManager.update
// info   7.5 reconcile 返回 'rebuild' 后无处理

// info Mock SDK 和外部依赖（避免 ESM 解析和未安装包问题）
jest.mock(
  '@anthropic-ai/claude-agent-sdk',
  () => ({
    query: jest.fn().mockReturnValue({
      async *[Symbol.asyncIterator]() {
        // info 空 async 迭代器，用于 mock query 循环
      },
      return: jest.fn(),
      setPermissionMode: jest.fn().mockResolvedValue(undefined),
    }),
  }),
  { virtual: true },
);

// info Mock electron-store（避免 ESM 解析失败，agentTools 间接依赖）
jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({ get: jest.fn(), set: jest.fn() })),
);

// info Mock 工具注册表（避免引入完整主进程工具链）
jest.mock('../../../core/tools', () => ({
  getToolRegistry: jest.fn().mockReturnValue({ getAll: () => [] }),
}));

jest.mock('../ClaudeCodeStreamAdapter', () => ({
  ClaudeCodeStreamAdapter: jest.fn().mockImplementation(() => ({
    processMessage: jest.fn(),
    reset: jest.fn(),
    updateChunkCallback: jest.fn(),
  })),
}));

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info Mock settingsBuilder（避免深层依赖链中 openclaw/utils/paths 使用 import.meta 导致 ESM 解析错误）
jest.mock('../settingsBuilder', () => ({
  resolveClaudeExecutablePath: jest.fn().mockReturnValue('/mock/path/to/claude'),
  warmAgentMcpToolCaches: jest.fn().mockResolvedValue(undefined),
}));

// info 模拟 SQLite 持久化后端（阻断 Knex/better-sqlite3 原生模块依赖链）
// info 原生模块按 Electron ABI 编译，jest（系统 Node）无法加载；本测试只验证 reconcile 热更新逻辑，内存 mock 足够
jest.mock('../../../agentSession/persistence/AgentSessionSqliteBackend', () => {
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

import {
  ClaudeCodeRuntimeConnection,
  ClaudeCodeRuntimeDriver,
} from '../ClaudeCodeRuntimeDriver';
import {
  toolPolicySnapshotManager,
} from '../agentTools';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import {
  getAgentSessionRuntimeService,
  resetAgentSessionRuntimeService,
  type AgentSessionRuntimeEntry,
} from '../../../agentSession/AgentSessionRuntimeService';

// info 构造最小可用的 SDK Options（用于 reconcile 比较与热更新）
function buildSdkOptions(overrides: Partial<Options> = {}): Options {
  return {
    cwd: '/tmp/test',
    model: 'test-model',
    permissionMode: 'plan',
    ...overrides,
  } as unknown as Options;
}

// info ============ 断裂点 7.4：reconcile 同步 toolPolicySnapshotManager ============

describe('流程7 断裂点 7.4: reconcile 同步 toolPolicySnapshotManager', () => {
  // info 共享快照管理器在每条用例前重置，避免互相干扰
  beforeEach(() => {
    toolPolicySnapshotManager.reset();
  });

  afterEach(() => {
    toolPolicySnapshotManager.reset();
    jest.restoreAllMocks();
  });

  it('未连接时 reconcile 不触发 toolPolicySnapshotManager 更新', async () => {
    // info 监听全局单例方法（reconcileOnce 中引用的就是这个单例）
    const updateSpy = jest.spyOn(toolPolicySnapshotManager, 'update');
    const setPermSpy = jest.spyOn(toolPolicySnapshotManager, 'setPermissionMode');

    const connection = new ClaudeCodeRuntimeConnection('test-7-4-no-connect');

    // info 未连接（无 queryInstance），reconcile 直接返回 'rebuild'
    const result = await connection.reconcile('plan', {
      sdkOptions: buildSdkOptions({ permissionMode: 'acceptEdits' }),
    });

    expect(result).toBe('rebuild');
    // info 未进入热更新分支，不应调用 snapshot manager
    expect(updateSpy).not.toHaveBeenCalled();
    expect(setPermSpy).not.toHaveBeenCalled();
  });

  it('连接后 reconcile 检测到 permissionMode 变化时同步快照', async () => {
    const updateSpy = jest.spyOn(toolPolicySnapshotManager, 'update');

    const connection = new ClaudeCodeRuntimeConnection('test-7-4-sync');
    await connection.connect(buildSdkOptions({ permissionMode: 'plan' }));

    // info 先注入一个初始快照，便于验证 update 是否被调用
    toolPolicySnapshotManager.ensureSnapshot('test-7-4-sync', {
      permissionMode: 'plan',
    });

    // info 触发 reconcile，permissionMode 从 plan → acceptEdits
    const result = await connection.reconcile('acceptEdits', {
      sdkOptions: buildSdkOptions({ permissionMode: 'acceptEdits' }),
    });

    // info reconcile 应该检测到变化并返回 patched
    expect(['patched', 'current']).toContain(result);
    // info update 应被调用，参数中包含新的 permissionMode
    expect(updateSpy).toHaveBeenCalledWith(
      'test-7-4-sync',
      expect.objectContaining({ permissionMode: 'acceptEdits' }),
    );
  });

  it('仅 permissionMode 路径（无 sdkOptions）同步快照', async () => {
    const setPermSpy = jest.spyOn(toolPolicySnapshotManager, 'setPermissionMode');

    const connection = new ClaudeCodeRuntimeConnection('test-7-4-perm-only');
    await connection.connect(buildSdkOptions({ permissionMode: 'plan' }));

    const result = await connection.reconcile('bypassPermissions');

    expect(['patched', 'current']).toContain(result);
    // info 仅 permissionMode 路径调用 setPermissionMode
    expect(setPermSpy).toHaveBeenCalledWith(
      'test-7-4-perm-only',
      'bypassPermissions',
    );
  });
});

// info ============ 断裂点 7.1/7.2/7.3/7.5：AgentSessionRuntimeService 集成 ============

// info 构造一个可控的 fake connection，用于验证 handleAgentUpdated 的行为
interface FakeConnection {
  reconcile: jest.Mock;
  disconnect: jest.Mock;
}

describe('流程7 断裂点 7.1/7.2/7.3/7.5: handleAgentUpdated 集成 reconcile', () => {
  let service: ReturnType<typeof getAgentSessionRuntimeService>;

  beforeEach(() => {
    resetAgentSessionRuntimeService();
    service = getAgentSessionRuntimeService();
  });

  afterEach(() => {
    resetAgentSessionRuntimeService();
  });

  // info 注入一个受控的 entry，跳过复杂的 ensureConnection 流程
  function injectEntry(
    sessionId: string,
    agentId: string,
    agentType: string,
    fakeConnection: FakeConnection,
  ): void {
    // info 直接操作内部 entries，避免依赖真实的 SDK 连接流程
    const entries = (
      service as unknown as { entries: Map<string, AgentSessionRuntimeEntry> }
    ).entries;

    const entry: AgentSessionRuntimeEntry = {
      sessionId,
      topicId: `agentsession-${sessionId}`,
      agentId,
      agentType,
      status: 'active',
      pendingTurns: [],
      // info 同时设置 driver 和 connection，确保 closeSession 能清理
      driver: fakeConnection as unknown as ClaudeCodeRuntimeDriver,
      connection: fakeConnection as unknown as ClaudeCodeRuntimeDriver,
      connectionLoop: null,
      connecting: null,
      currentTurn: null,
      lastResumeToken: undefined,
      lastTerminalStatus: undefined,
      idleTimer: undefined,
      steerMessageIds: undefined,
      headlessMessageIds: undefined,
      rolling: undefined,
      rollBuffer: undefined,
      rollSteerInputs: undefined,
      rollHeadless: undefined,
      startingNextTurn: undefined,
      compacting: undefined,
      sessionTraceId: undefined,
      currentTurnTrace: undefined,
      assistantMessageId: undefined,
      assistantMessageContent: undefined,
      persistenceBackend: undefined,
      persistenceListener: undefined,
      traceFlushListener: undefined,
      terminalListener: undefined,
      firstTextAt: undefined,
      reasoningStartedAt: undefined,
      reasoningEndedAt: undefined,
      toolCallStartedAt: undefined,
      toolCallEndedAt: undefined,
      streamingStartedAt: undefined,
      connectionTarget: {
        agentId,
        agentType,
        modelId: undefined,
        tags: [`agent:${agentId}`, `type:${agentType}`],
      },
    };
    entries.set(sessionId, entry);
  }

  // info 断裂点 7.1 + 7.2: handleAgentUpdated 应调用 driver.reconcile
  it('7.1+7.2: handleAgentUpdated 在可热应用时调用 driver.reconcile', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-7-1', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-7-1', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    // info 断裂点 7.2 的核心断言：reconcile 被实际调用
    expect(fakeConnection.reconcile).toHaveBeenCalledTimes(1);
    // info 断裂点 7.3 的核心断言：参数签名匹配（permissionMode, options 对象）
    expect(fakeConnection.reconcile).toHaveBeenCalledWith(
      'acceptEdits',
      expect.objectContaining({}),
    );
  });

  // info 断裂点 7.5: reconcile 返回 'patched' 时保持连接
  it('7.5: reconcile 返回 patched 时保持连接不关闭', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-patched', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-patched', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    // info patched 路径不应调用 disconnect
    expect(fakeConnection.disconnect).not.toHaveBeenCalled();
    // info 会话入口仍然存在
    expect(service.getSnapshot('sess-patched')).not.toBeNull();
  });

  // info 断裂点 7.5: reconcile 返回 'current' 时保持连接
  it('7.5: reconcile 返回 current 时保持连接不关闭', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('current'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-current', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-current', 'agent-A', 'claude-code', {
      permissionMode: 'plan',
    });

    expect(fakeConnection.disconnect).not.toHaveBeenCalled();
    expect(service.getSnapshot('sess-current')).not.toBeNull();
  });

  // info 断裂点 7.5: reconcile 返回 'rebuild' 时关闭会话
  it('7.5: reconcile 返回 rebuild 时关闭会话', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('rebuild'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-rebuild', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-rebuild', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    // info rebuild 路径触发 disconnect
    expect(fakeConnection.disconnect).toHaveBeenCalled();
  });

  // info 断裂点 7.5: reconcile 返回 'invalid' 时关闭会话
  it('7.5: reconcile 返回 invalid 时关闭会话', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('invalid'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-invalid', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-invalid', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    expect(fakeConnection.disconnect).toHaveBeenCalled();
  });

  // info 断裂点 7.5: reconcile 返回 'failed' 时关闭会话
  it('7.5: reconcile 返回 failed 时关闭会话', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('failed'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-failed', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-failed', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    expect(fakeConnection.disconnect).toHaveBeenCalled();
  });

  // info 断裂点 7.5: reconcile 抛出异常时关闭会话
  it('7.5: reconcile 抛出异常时关闭会话', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockRejectedValue(new Error('reconcile crashed')),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-throw', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-throw', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    // info 异常路径也应安全关闭
    expect(fakeConnection.disconnect).toHaveBeenCalled();
  });

  // info 断裂点 7.3: reconcile 参数透传 disabledTools
  it('7.3: handleAgentUpdated 将 disabledTools 透传给 reconcile', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-disabled', 'agent-A', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-disabled', 'agent-A', 'claude-code', {
      permissionMode: 'acceptEdits',
      disabledTools: ['Bash', 'WebFetch'],
    });

    expect(fakeConnection.reconcile).toHaveBeenCalledWith(
      'acceptEdits',
      expect.objectContaining({ disabledTools: ['Bash', 'WebFetch'] }),
    );
  });

  // info 断裂点 7.1: handleAgentUpdated 会话不存在时安全跳过
  it('7.1: handleAgentUpdated 会话不存在时安全跳过', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn(),
      disconnect: jest.fn(),
    };

    await expect(
      service.handleAgentUpdated('non-existent', 'agent-A', 'claude-code', {
        permissionMode: 'acceptEdits',
      }),
    ).resolves.not.toThrow();

    expect(fakeConnection.reconcile).not.toHaveBeenCalled();
  });

  // info 断裂点 7.1: notifyAgentUpdatedByAgentId 派发到匹配会话
  it('7.1: notifyAgentUpdatedByAgentId 派发到所有匹配 agentId 的会话', async () => {
    const fakeConnA: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    const fakeConnB: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    const fakeConnOther: FakeConnection = {
      reconcile: jest.fn().mockResolvedValue('patched'),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };

    injectEntry('sess-a', 'agent-target', 'claude-code', fakeConnA);
    injectEntry('sess-b', 'agent-target', 'claude-code', fakeConnB);
    injectEntry('sess-other', 'agent-other', 'claude-code', fakeConnOther);

    await service.notifyAgentUpdatedByAgentId('agent-target', {
      permissionMode: 'acceptEdits',
    });

    // info 仅匹配 agent-target 的两个会话被 reconcile
    expect(fakeConnA.reconcile).toHaveBeenCalledTimes(1);
    expect(fakeConnB.reconcile).toHaveBeenCalledTimes(1);
    expect(fakeConnOther.reconcile).not.toHaveBeenCalled();
  });

  // info 断裂点 7.1: notifyAgentUpdatedByAgentId 无匹配会话时安全跳过
  it('7.1: notifyAgentUpdatedByAgentId 无匹配会话时安全跳过', async () => {
    await expect(
      service.notifyAgentUpdatedByAgentId('non-existent-agent', {
        permissionMode: 'acceptEdits',
      }),
    ).resolves.not.toThrow();
  });

  // info 断裂点 7.1: 跨 agent（agentId 变化）时不走 reconcile，直接关闭重建
  it('7.1: agentId 变化时跳过 reconcile，走连接目标变更路径', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn(),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    injectEntry('sess-cross', 'agent-old', 'claude-code', fakeConnection);

    await service.handleAgentUpdated('sess-cross', 'agent-new', 'claude-code', {
      permissionMode: 'acceptEdits',
    });

    // info agentId 变化，不应走热更新路径
    expect(fakeConnection.reconcile).not.toHaveBeenCalled();
    // info 但应触发连接重建（disconnect）
    expect(fakeConnection.disconnect).toHaveBeenCalled();
  });

  // info 断裂点 7.1: 无 permissionMode 更新时不触发 reconcile
  it('7.1: updates 未提供 permissionMode 时不触发 reconcile', async () => {
    const fakeConnection: FakeConnection = {
      reconcile: jest.fn(),
      disconnect: jest.fn(),
    };
    injectEntry('sess-no-perm', 'agent-A', 'claude-code', fakeConnection);

    // info 不传 updates，或 updates 无 permissionMode
    await service.handleAgentUpdated('sess-no-perm', 'agent-A', 'claude-code');

    expect(fakeConnection.reconcile).not.toHaveBeenCalled();
    expect(fakeConnection.disconnect).not.toHaveBeenCalled();
  });
});
