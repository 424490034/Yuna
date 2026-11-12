/**
 * petIdeEventBridgeStartup.test.ts - 桌宠桥接器启动基线测试
 * 场景：IDE 启动时历史子任务已终态，桥接器不得补发旧完成气泡。
 * @jest-environment node
 */
export {};

// info 日志桩：桥接器告警不落盘
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 设置存储桩：启动基线不读设置
jest.mock('../petSettingsStore', () => ({
  getPetSettingsStore: jest.fn(),
}));

// info 深度联动桩：启动基线不订阅内核事件流
jest.mock('../petDeepBridge', () => ({
  initPetDeepBridge: jest.fn(),
}));

// info 应用通知桩：记录通知窗调用，避免真实创建窗口
jest.mock('../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

import { winNotification } from '../../ElectronNotification';
import { getPetSettingsStore } from '../petSettingsStore';

/** 子任务视图桩（仅保留桥接器读取字段） */
type FakeSubTaskView = {
  /** 子任务 id */
  id: string;
  /** 子任务标题 */
  title: string;
  /** 子任务状态 */
  status: 'running' | 'waiting_input' | 'completed' | 'failed' | 'stopped';
  /** 开始时间 */
  startedAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 结果摘要 */
  lastResultSummary: string;
  /** 输出摘要 */
  lastOutputSummary: string;
};

/** 运行轮摘要桩 */
type FakeRunningTurn = {
  /** 归属线程 id */
  threadId: string;
  /** 开始时间 */
  startedAt: number;
};

/** 当前测试的子任务视图（用例内可变） */
let subTaskViews: FakeSubTaskView[] = [];

/** 当前测试的运行轮（用例内可变） */
let runningTurns: FakeRunningTurn[] = [];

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
    // info 快照桩：agentSessions 驱动子任务遍历，threads 供标题回查
    jest.doMock('../../nodeServer/server/ideAsync/chatRpc', () => ({
      readSnapshot: () => ({
        threads: [{ id: 't1', title: '历史任务' }],
        agentSessions: { t1: {} },
      }),
    }));
    // info 用量事件桩：桥接器启动路径不读用量明细
    jest.doMock('../../aiRuntime/ide/chat/usageStatsService', () => ({
      readIdeUsageEvents: () => [],
    }));
    // info 会话服务桩：子任务视图与运行轮由用例注入
    jest.doMock('../../aiRuntime/ide/chat/ideChatService', () => ({
      readIdeUsageStatsSetting: () => ({ enabled: false }),
      listSubAgentSnapshotViews: (threadId: string) =>
        threadId === 't1' ? subTaskViews : [],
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
        typeof event === 'object' && event !== null && 'type' in event && (event as { type: string }).type === type,
    );
};

describe('petIdeEventBridge 启动基线', () => {
  beforeEach(() => {
    // info 清理通知记录与可变状态，防止用例间串扰
    jest.clearAllMocks();
    mockWin.webContents.send.mockClear();
    subTaskViews = [];
    runningTurns = [];
    jest.useFakeTimers();
  });

  afterEach(() => {
    // info 恢复真实定时器，避免影响其他用例
    jest.useRealTimers();
  });

  it('启动时不为历史终态子任务补发完成气泡', async () => {
    subTaskViews = [
      {
        id: 'ta-1',
        title: '调用网页搜索工具',
        status: 'completed',
        startedAt: 1000,
        updatedAt: 101_000,
        lastResultSummary: '搞定啦',
        lastOutputSummary: '',
      },
    ];
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );
    bridge.initPetIdeEventBridge();
    jest.advanceTimersByTime(1000);
    expect(sentEvents('subtask-settled')).toHaveLength(0);
    bridge.destroyPetIdeEventBridge();
  });

  it('启动后新完成的子任务仍正常推送', async () => {
    subTaskViews = [
      {
        id: 'ta-1',
        title: '历史任务',
        status: 'completed',
        startedAt: 1000,
        updatedAt: 101_000,
        lastResultSummary: '旧结果',
        lastOutputSummary: '',
      },
    ];
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );
    bridge.initPetIdeEventBridge();
    jest.advanceTimersByTime(1000);
    subTaskViews = [
      ...subTaskViews,
      {
        id: 'ta-2',
        title: '新任务',
        status: 'completed',
        startedAt: 2000,
        updatedAt: 202_000,
        lastResultSummary: '新结果',
        lastOutputSummary: '',
      },
    ];
    jest.advanceTimersByTime(1000);
    const events = sentEvents('subtask-settled');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ taskId: 'ta-2', title: '新任务' });
    bridge.destroyPetIdeEventBridge();
  });

  it('开工时不清空终态基线，避免历史子任务重放', async () => {
    subTaskViews = [
      {
        id: 'ta-1',
        title: '历史任务',
        status: 'completed',
        startedAt: 1000,
        updatedAt: 101_000,
        lastResultSummary: '旧结果',
        lastOutputSummary: '',
      },
    ];
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );
    bridge.initPetIdeEventBridge();
    jest.advanceTimersByTime(1000);
    runningTurns = [{ threadId: 't1', startedAt: Date.now() }];
    jest.advanceTimersByTime(1000);
    expect(sentEvents('work-start')).toHaveLength(1);
    expect(sentEvents('subtask-settled')).toHaveLength(0);
    bridge.destroyPetIdeEventBridge();
  });

  it('下载通知开启时发送应用通知，桌宠总开关关闭时不发桌宠事件', async () => {
    const settings = { enabled: false, downloadNotice: true };
    (getPetSettingsStore as unknown as jest.Mock).mockReturnValue({
      getSettings: () => settings,
    });
    const bridge = await loadBridge();
    bridge.registerPetWindow(
      mockWin as unknown as Parameters<typeof bridge.registerPetWindow>[0],
    );

    bridge.pushDownloadNotice({
      kind: 'task',
      ok: true,
      title: '下载完成',
      body: 'demo.bin',
      speech: '下载完成：demo.bin',
    });

    expect(winNotification).toHaveBeenCalledWith({
      title: '下载完成',
      body: 'demo.bin',
    });
    expect(sentEvents('download-notice')).toHaveLength(0);

    settings.enabled = true;
    bridge.pushDownloadNotice({
      kind: 'task',
      ok: true,
      title: '下载完成',
      body: 'demo.bin',
      speech: '下载完成：demo.bin',
    });
    expect(sentEvents('download-notice')).toHaveLength(1);
  });
});
