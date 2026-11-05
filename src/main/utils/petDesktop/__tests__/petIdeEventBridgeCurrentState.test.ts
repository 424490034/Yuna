/**
 * petIdeEventBridgeCurrentState.test.ts — 桌宠窗口就绪时当前工作态补发测试
 * 场景：宠物启动时 IDE 已有运行中会话（轮询基线已吞掉首个 work-start），
 * 补发逻辑必须让新窗口立即收到 work-start，且不污染轮询基线。
 *
 * @jest-environment node
 */

// info 日志桩：兜底告警不落盘
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 设置存储桩：补发路径不读设置，避免加载 electron-store
jest.mock('../petSettingsStore', () => ({
  getPetSettingsStore: jest.fn(),
}));

// info 深度联动桩：补发路径不订阅内核事件流
jest.mock('../petDeepBridge', () => ({
  initPetDeepBridge: jest.fn(),
}));

/** 测试用假窗口形状（仅补发路径所需成员） */
interface FakePetWindow {
  /** 窗口存活标记（桩恒为存活） */
  isDestroyed: () => boolean;
  /** 渲染进程通信桩（send 记录推送调用） */
  webContents: { send: jest.Mock<void, [string, unknown]> };
}

/** 桌宠窗口假实例（经 globalThis 共享键注入被测模块） */
const mockWin: FakePetWindow = {
  isDestroyed: () => false,
  webContents: { send: jest.fn() },
};

/** 运行轮摘要形状（与 ideChatService 真实导出一致） */
interface RunningTurnSummary {
  /** 归属线程 id */
  threadId: string;
  /** 轮次开始时间戳（毫秒） */
  startedAt: number;
}

/**
 * 在隔离模块注册表中加载被测桥接器（模块内含单例状态，逐用例全新实例）
 * @param runningTurns 运行轮摘要桩（补发数据源）
 * @param threads 会话快照线程桩（标题回查数据源）
 */
const loadBridge = async (
  runningTurns: RunningTurnSummary[],
  threads: Array<{ id: string; title: string }>,
): Promise<typeof import('../petIdeEventBridge')> => {
  /** 被测模块引用 */
  let mod = {} as typeof import('../petIdeEventBridge');
  await jest.isolateModulesAsync(async () => {
    // info 快照桩：threads 供标题回查，agentSessions 补发路径不消费
    jest.doMock('../../nodeServer/server/ideAsync/chatRpc', () => ({
      readSnapshot: () => ({ threads, agentSessions: {} }),
    }));
    // info 用量事件桩：补发路径不读用量
    jest.doMock('../../aiRuntime/ide/chat/usageStatsService', () => ({
      readIdeUsageEvents: () => [],
    }));
    // info 会话服务桩：运行轮摘要即补发数据源
    jest.doMock('../../aiRuntime/ide/chat/ideChatService', () => ({
      readIdeUsageStatsSetting: () => ({ enabled: false }),
      listSubAgentSnapshotViews: () => [],
      getIdeRunningTurnSummaries: () => runningTurns,
    }));
    mod = (await import('../petIdeEventBridge')) as typeof import('../petIdeEventBridge');
  });
  return mod;
};

/** 注入共享窗口 getter（被测模块经 globalThis 键读取窗口，键名与实现常量一致） */
const injectSharedWindow = (win: FakePetWindow | null): void => {
  (globalThis as Record<string, unknown>).__yunaPetWindow__ = { get: () => win };
};

describe('pushCurrentWorkState', () => {
  beforeEach(() => {
    // info 清空窗口推送记录，防止跨用例串扰
    mockWin.webContents.send.mockClear();
  });

  afterEach(() => {
    // info 清理共享键，防窗口桩泄漏到其他测试
    delete (globalThis as Record<string, unknown>).__yunaPetWindow__;
  });

  it('IDE 有运行中会话时向窗口补发一次 work-start', async () => {
    injectSharedWindow(mockWin);
    const bridge = await loadBridge(
      [{ threadId: 't1', startedAt: Date.now() - 1000 }],
      [{ id: 't1', title: '任务A' }],
    );
    bridge.pushCurrentWorkState();
    // info 过滤出 work-start 事件断言补发次数与负载
    const sent = mockWin.webContents.send.mock.calls.filter(
      (c) => (c[1] as { type: string })?.type === 'work-start',
    );
    expect(sent).toHaveLength(1);
    expect(sent[0][1]).toMatchObject({ type: 'work-start', threadId: 't1', title: '任务A' });
  });

  it('IDE 无运行会话时不补发', async () => {
    injectSharedWindow(mockWin);
    const bridge = await loadBridge([], []);
    bridge.pushCurrentWorkState();
    expect(mockWin.webContents.send).not.toHaveBeenCalled();
  });

  it('窗口为 null 时静默返回不推送', async () => {
    injectSharedWindow(null);
    const bridge = await loadBridge(
      [{ threadId: 't1', startedAt: Date.now() - 1000 }],
      [{ id: 't1', title: '任务A' }],
    );
    bridge.pushCurrentWorkState();
    expect(mockWin.webContents.send).not.toHaveBeenCalled();
  });
});
