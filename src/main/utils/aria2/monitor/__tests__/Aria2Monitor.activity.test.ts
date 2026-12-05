import type { Aria2ActivityUpdatedPayload } from '../../types/monitor';

/** 广播事件 */
const broadcasts: Array<{ type: string; data: unknown }> = [];
/** 记录的活动事件 */
const recordedActivities: Array<{
  gid: string;
  kind: string;
  occurredAt: number;
  accuracy: string;
}> = [];
/** 覆盖率缺口 */
const activityGaps: number[] = [];
/** 已提交的任务终态事件 */
const committedOccurrences: Array<Record<string, unknown>> = [];

/** 持久化任务状态 */
let persistedStates: Array<{
  gid: string;
  status: string;
  updatedAt: number;
}> = [];

/** 存储桩 */
const mockStore = {
  queryTaskStates: jest.fn(() => persistedStates),
  upsertTaskStates: jest.fn(),
  commitTaskOccurrence: jest.fn(
    (input: {
      gid: string;
      action: string;
      status: string;
      name: string;
      detail: string;
      occurredAt: number;
      accuracy: string;
      activityKind: string | null;
      notification: {
        sourceKey: string;
        category: string;
        severity: string;
        title: string;
        body: string;
      } | null;
      dailyField: string | null;
    }) => {
      if (input.activityKind) {
        recordedActivities.push({
          gid: input.gid,
          kind: input.activityKind,
          occurredAt: input.occurredAt,
          accuracy: input.accuracy,
        });
      }
      const occurrence = {
        ...input,
        occurrenceId:
          input.notification?.sourceKey ?? `${input.action}:${input.gid}`,
        generation: 'gen-1',
        revision: recordedActivities.length,
        dispatchedAt: null,
      };
      committedOccurrences.push(occurrence);
      return occurrence;
    },
  ),
  listUndispatchedTaskOccurrences: jest.fn(() => []),
  markTaskOccurrenceDispatched: jest.fn(() => true),
  insertActivity: jest.fn(),
  addTaskDay: jest.fn(),
  insertSample: jest.fn(),
  insertTaskSamples: jest.fn(),
  markActivityCoverageGap: jest.fn((at: number) => {
    activityGaps.push(at);
    return {
      generation: 'gen-1',
      revision: 100 + activityGaps.length,
      coverageGapAt: at,
    };
  }),
  markTransferCoverageGap: jest.fn(() => 1),
  checkpointTransfer: jest.fn(() => 1),
  insertNotification: jest.fn(() => ({
    id: 1,
    sourceKey: null,
    category: 'task-complete',
    severity: 'info',
    title: '完成',
    body: '',
    gid: 'g1',
    isRead: false,
    createTime: Date.now(),
  })),
  countUnread: jest.fn(() => 0),
  cleanup: jest.fn(),
};

jest.mock('../../storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => mockStore,
  closeAria2HistoryStore: jest.fn(),
}));

jest.mock('../../storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ has: () => false }),
}));

jest.mock('../../../logger', () => ({
  aria2Logger: { warn: jest.fn(), info: jest.fn() },
}));

jest.mock('../../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

jest.mock('../../../nodeServer/utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(
    (_win: unknown, _key: unknown, payload: { type: string; data: unknown }) => {
      broadcasts.push(payload);
    },
  ),
}));

jest.mock('../../../nodeServer/mainWindow', () => ({
  __esModule: true,
  default: { mainWindow: null, getMainWindow: () => null },
}));

jest.mock('../../utils/index', () => ({
  showItemInFolder: jest.fn(),
}));

jest.mock('../../utils/taskSamples', () => ({
  appendTaskSample: (samples: unknown[], sample: unknown) => [
    ...samples,
    sample,
  ],
}));

jest.mock('../../notice/aria2SystemNotificationBridge', () => ({
  createAria2SystemNotificationBridge: () => ({
    handle: jest.fn(),
    handleBatch: jest.fn(),
    dispose: jest.fn(),
  }),
}));

import { Aria2Monitor } from '../Aria2Monitor';
import {
  setDownloadCenterTaskStateResolver,
  setTaskNoticeSink,
} from '../../notice/aria2TaskNoticeSink';

/** 任务快照 */
let currentTasks: Array<Record<string, unknown>> = [];
/** 是否让引擎请求失败 */
let engineFails = false;

/** 引擎客户端桩 */
const client = {
  getVersion: jest.fn(async () => ({ version: '1.37.0' })),
  getGlobalStat: jest.fn(async () => {
    if (engineFails) {
      throw new Error('engine offline');
    }
    return { downloadSpeed: '0', uploadSpeed: '0', numActive: '0' };
  }),
  fetchDownloadingTaskList: jest.fn(async () =>
    currentTasks.filter((task) => task.status === 'active'),
  ),
  fetchStoppedTaskList: jest.fn(async () =>
    currentTasks.filter((task) => task.status !== 'active'),
  ),
};

/** 推进一轮监控 */
const advanceTick = async () => {
  await jest.advanceTimersByTimeAsync(2000);
};

describe('Aria2Monitor 活动耐久统计', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(20_000));
    broadcasts.length = 0;
    recordedActivities.length = 0;
    activityGaps.length = 0;
    committedOccurrences.length = 0;
    persistedStates = [];
    currentTasks = [];
    engineFails = false;
    mockStore.commitTaskOccurrence.mockClear();
    mockStore.upsertTaskStates.mockClear();
    mockStore.markActivityCoverageGap.mockClear();
    mockStore.insertNotification.mockClear();
  });

  afterEach(() => {
    Aria2Monitor.stop();
    // 重置模块加载即注册的全局 sink 与解析器，避免跨用例污染
    setTaskNoticeSink(null);
    setDownloadCenterTaskStateResolver(null);
    jest.useRealTimers();
  });

  it('启动时对关闭期间完成的任务记录恢复完成事件', async () => {
    persistedStates = [{ gid: 'g1', status: 'active', updatedAt: 5000 }];
    currentTasks = [
      {
        gid: 'g1',
        status: 'complete',
        totalLength: '100',
        completedLength: '100',
        files: [{ path: '/tmp/a.bin' }],
      },
    ];

    Aria2Monitor.start(client as never);
    await advanceTick();

    expect(recordedActivities).toEqual([
      expect.objectContaining({
        gid: 'g1',
        kind: 'download_completed',
        accuracy: 'recovered',
      }),
    ]);
    expect(activityGaps).toEqual([5000]);
    const activityEvent = broadcasts.find(
      (item) => item.type === 'activity-updated',
    )?.data as Aria2ActivityUpdatedPayload | undefined;
    expect(activityEvent?.revision).toBe(1);
    expect(mockStore.insertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKey: 'task:g1:task-complete',
        category: 'task-complete',
        gid: 'g1',
      }),
    );
    expect(mockStore.markTaskOccurrenceDispatched).toHaveBeenCalledWith(
      'task:g1:task-complete',
    );
  });

  it('稳定后新增任务记录精确提交事件', async () => {
    Aria2Monitor.start(client as never);
    await advanceTick();
    await advanceTick();
    await advanceTick();

    currentTasks = [
      {
        gid: 'g2',
        status: 'active',
        totalLength: '100',
        completedLength: '10',
        files: [{ path: '/tmp/b.bin' }],
      },
    ];
    await advanceTick();

    expect(recordedActivities).toEqual([
      expect.objectContaining({
        gid: 'g2',
        kind: 'submitted',
        accuracy: 'exact',
      }),
    ]);
  });

  it('任务从等待进入活动时写入开始通知', async () => {
    Aria2Monitor.start(client as never);
    await advanceTick();
    await advanceTick();
    await advanceTick();

    currentTasks = [
      {
        gid: 'g-start',
        status: 'waiting',
        totalLength: '100',
        completedLength: '0',
        files: [{ path: '/tmp/start.bin' }],
      },
    ];
    await advanceTick();
    currentTasks = [
      {
        gid: 'g-start',
        status: 'active',
        totalLength: '100',
        completedLength: '10',
        files: [{ path: '/tmp/start.bin' }],
      },
    ];
    await advanceTick();

    expect(mockStore.insertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKey: 'task:g-start:task-start',
        category: 'task-start',
        gid: 'g-start',
      }),
    );
  });

  it('轮询失败标记覆盖率缺口，恢复后完成按恢复精度记录', async () => {
    currentTasks = [
      {
        gid: 'g3',
        status: 'active',
        totalLength: '100',
        completedLength: '10',
        files: [{ path: '/tmp/c.bin' }],
      },
    ];
    Aria2Monitor.start(client as never);
    await advanceTick();
    await advanceTick();
    await advanceTick();

    engineFails = true;
    await advanceTick();
    expect(activityGaps.length).toBe(1);

    engineFails = false;
    currentTasks = [
      {
        gid: 'g3',
        status: 'complete',
        totalLength: '100',
        completedLength: '100',
        files: [{ path: '/tmp/c.bin' }],
      },
    ];
    await advanceTick();

    expect(recordedActivities).toEqual([
      expect.objectContaining({
        gid: 'g3',
        kind: 'download_completed',
        accuracy: 'recovered',
      }),
    ]);
  });
});
