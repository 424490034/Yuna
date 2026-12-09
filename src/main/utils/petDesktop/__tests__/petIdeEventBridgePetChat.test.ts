/**
 * petIdeEventBridgePetChat.test.ts — 桌宠内部对话线程不计入工作态测试
 * 场景：桌宠自身的对话/碎碎念跑在 `pet-desktop-*` 专属线程，其 LLM 轮次不得被
 * 工作态轮询当成「IDE 工作」，否则会触发工作动画并用工作输出/收工对话覆盖气泡。
 *
 * @jest-environment node
 */
export {};

// info 日志桩：桥接器告警不落盘
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 设置存储桩：工作态轮询不读设置
jest.mock('../petSettingsStore', () => ({
  getPetSettingsStore: jest.fn(),
}));

// info 深度联动桩：本用例只测轮询聚合
jest.mock('../petDeepBridge', () => ({
  initPetDeepBridge: jest.fn(),
}));

// info 应用通知桩：收工系统通知不真实创建窗口
jest.mock('../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

/** 运行轮摘要桩 */
type FakeRunningTurn = {
  /** 归属线程 id */
  threadId: string;
  /** 开始时间 */
  startedAt: number;
};

/** 会话快照条目桩（仅桥接器读取字段） */
type FakeSessionEntry = {
  /** 会话状态 */
  status: 'running' | 'waiting_input' | 'completed' | 'failed' | 'stopped';
  /** 开始时间 */
  startedAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 最近结果摘要 */
  lastResultSummary: string;
  /** 最近输出摘要 */
  lastOutputSummary: string;
  /** 最近输入摘要 */
  lastInputSummary: string;
};

/** 当前测试的运行轮（用例内可变） */
let runningTurns: FakeRunningTurn[] = [];

/** 当前测试的会话快照（用例内可变） */
let agentSessions: Record<string, FakeSessionEntry> = {};

/** 假桌宠窗口（记录推送事件） */
const mockWin = {
  /** 窗口存活标记 */
  isDestroyed: () => false,
  /** 渲染进程通信桩 */
  webContents: { send: jest.fn<void, [string, unknown]>() },
};

/**
 * 在隔离模块注册表中加载被测桥接器（模块内含单例状态，逐用例全新实例）
 * @returns 桥接器模块
 */
const loadBridge = async (): Promise<typeof import('../petIdeEventBridge')> => {
  /** 被测模块引用 */
  let mod = {} as typeof import('../petIdeEventBridge');
  await jest.isolateModulesAsync(async () => {
    // info 快照桩：闭包读取可变状态，模拟线程进出
    jest.doMock('../../nodeServer/server/ideAsync/chatRpc', () => ({
      readSnapshot: () => ({ threads: [], agentSessions }),
    }));
    // info 用量事件桩：工作态轮询不读用量明细
    jest.doMock('../../aiRuntime/ide/chat/usageStatsService', () => ({
      readIdeUsageEvents: () => [],
    }));
    // info 会话服务桩：运行轮与子任务由用例注入
    jest.doMock('../../aiRuntime/ide/chat/ideChatService', () => ({
      readIdeUsageStatsSetting: () => ({ enabled: false }),
      listSubAgentSnapshotViews: () => [],
      getIdeRunningTurnSummaries: () => runningTurns,
    }));
    mod = (await import('../petIdeEventBridge')) as typeof import('../petIdeEventBridge');
  });
  return mod;
};

/** 过滤指定类型的推送事件 */
const sentEvents = (type: string): unknown[] => {
  return mockWin.webContents.send.mock.calls
    .map((call) => call[1])
    .filter(
      (event): event is { type: string } =>
        typeof event === 'object' &&
        event !== null &&
        'type' in event &&
        (event as { type: string }).type === type,
    );
};

/** 构造一个完整会话条目 */
const sessionEntry = (
  overrides: Partial<FakeSessionEntry> = {},
): FakeSessionEntry => ({
  status: 'running',
  startedAt: 1000,
  updatedAt: 2000,
  lastResultSummary: '',
  lastOutputSummary: '',
  lastInputSummary: '',
  ...overrides,
});

describe('petIdeEventBridge 桌宠内部线程过滤', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWin.webContents.send.mockClear();
    runningTurns = [];
    agentSessions = {};
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('仅桌宠内部对话线程运行时不触发工作动画/输出/收工/等待输入', async () => {
    runningTurns = [{ threadId: 'pet-desktop-main#whisper', startedAt: 1000 }];
    agentSessions = {
      'pet-desktop-main#whisper': sessionEntry({
        status: 'waiting_input',
        lastOutputSummary: '碎碎念正文',
        lastInputSummary: '随便碎碎念一句',
      }),
    };
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );
    bridge.initPetIdeEventBridge();
    jest.advanceTimersByTime(3000);

    expect(sentEvents('work-start')).toHaveLength(0);
    expect(sentEvents('work-output')).toHaveLength(0);
    expect(sentEvents('work-end')).toHaveLength(0);
    expect(sentEvents('waiting-input')).toHaveLength(0);
    bridge.destroyPetIdeEventBridge();
  });

  it('真实任务线程照常开工，桌宠线程并存不重复开工，真实任务结束后正常收工', async () => {
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );
    bridge.initPetIdeEventBridge();

    // info 基线为空时真实任务线程启动 → 开工
    runningTurns = [{ threadId: 't1', startedAt: 1000 }];
    agentSessions = { t1: sessionEntry({ lastOutputSummary: '正在处理' }) };
    jest.advanceTimersByTime(1000);
    expect(sentEvents('work-start')).toHaveLength(1);

    // info 桌宠线程加入运行集：不应产生新的开工
    runningTurns = [
      { threadId: 't1', startedAt: 1000 },
      { threadId: 'pet-desktop-main', startedAt: 1500 },
    ];
    agentSessions['pet-desktop-main'] = sessionEntry({ startedAt: 1500, updatedAt: 1800 });
    jest.advanceTimersByTime(1000);
    expect(sentEvents('work-start')).toHaveLength(1);

    // info 真实任务结束、桌宠线程仍在：应正常收工（桌宠线程不持有工作态）
    runningTurns = [{ threadId: 'pet-desktop-main', startedAt: 1500 }];
    agentSessions.t1 = sessionEntry({
      status: 'completed',
      startedAt: 1000,
      updatedAt: 5000,
      lastResultSummary: '完成',
    });
    jest.advanceTimersByTime(1000);
    const ends = sentEvents('work-end');
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ type: 'work-end', threadId: 't1' });

    // info 桌宠线程后续结束不再产生第二次收工
    runningTurns = [];
    agentSessions['pet-desktop-main'] = sessionEntry({
      status: 'completed',
      startedAt: 1500,
      updatedAt: 6000,
    });
    jest.advanceTimersByTime(1000);
    expect(sentEvents('work-end')).toHaveLength(1);
    bridge.destroyPetIdeEventBridge();
  });

  it('pushCurrentWorkState 忽略桌宠内部线程', async () => {
    (globalThis as Record<string, unknown>).__yunaPetWindow__ = { get: () => mockWin };
    try {
      runningTurns = [{ threadId: 'pet-desktop-main', startedAt: 1000 }];
      const bridge = await loadBridge();
      bridge.pushCurrentWorkState();
      expect(mockWin.webContents.send).not.toHaveBeenCalled();

      runningTurns = [{ threadId: 't1', startedAt: 1000 }];
      bridge.pushCurrentWorkState();
      const starts = sentEvents('work-start');
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({ type: 'work-start', threadId: 't1' });
    } finally {
      delete (globalThis as Record<string, unknown>).__yunaPetWindow__;
    }
  });
});
