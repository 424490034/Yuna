import type { Aria2MonitorEventPayload } from '../../types/monitor';

/** 广播事件收集 */
const broadcasts: Array<{ type: string; data: unknown }> = [];

/** 存储桩 */
const mockStore = {
  queryTaskStates: jest.fn(() => []),
  upsertTaskStates: jest.fn(),
  commitTaskOccurrence: jest.fn(() => null),
  listUndispatchedTaskOccurrences: jest.fn(() => []),
  markTaskOccurrenceDispatched: jest.fn(() => true),
  insertActivity: jest.fn(),
  addTaskDay: jest.fn(),
  insertSample: jest.fn(),
  insertTaskSamples: jest.fn(),
  markActivityCoverageGap: jest.fn(() => ({
    generation: 'gen-1',
    revision: 1,
    coverageGapAt: 1,
  })),
  markTransferCoverageGap: jest.fn(() => 1),
  checkpointTransfer: jest.fn(() => 1),
  insertNotification: jest.fn(() => null),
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

/** 全局统计桩返回值 */
let globalStat: Record<string, string> = {
  downloadSpeed: '0',
  uploadSpeed: '0',
  numActive: '0',
};

/** 引擎客户端桩 */
const client = {
  getVersion: jest.fn(async () => ({ version: '1.37.0' })),
  getGlobalStat: jest.fn(async () => globalStat),
  fetchDownloadingTaskList: jest.fn(async () => []),
  fetchStoppedTaskList: jest.fn(async () => []),
};

/** 推进一轮监控（MONITOR_INTERVAL=2000） */
const advanceTick = async () => {
  await jest.advanceTimersByTimeAsync(2000);
};

/** 收集 stats-updated 广播 */
const statsBroadcasts = () =>
  broadcasts.filter(
    (item): item is { type: 'stats-updated'; data: Record<string, unknown> } =>
      item.type === 'stats-updated',
  );

describe('Aria2Monitor stats-updated 空闲静默', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(20_000));
    broadcasts.length = 0;
    globalStat = { downloadSpeed: '0', uploadSpeed: '0', numActive: '0' };
    mockStore.insertSample.mockClear();
  });

  afterEach(() => {
    Aria2Monitor.stop();
    setTaskNoticeSink(null);
    setDownloadCenterTaskStateResolver(null);
    jest.useRealTimers();
  });

  it('持续空闲时只在首个空闲周期广播一次终态，后续周期静默', async () => {
    Aria2Monitor.start(client as never);
    await advanceTick();
    await advanceTick();
    await advanceTick();

    const stats = statsBroadcasts();
    expect(stats).toHaveLength(1);
    expect(stats[0].data).toEqual(
      expect.objectContaining({
        downloadSpeed: 0,
        uploadSpeed: 0,
        activeCount: 0,
      }),
    );
  });

  it('空闲转活跃后广播恢复，活跃转空闲再补发一次终态并重新静默', async () => {
    Aria2Monitor.start(client as never);
    await advanceTick();

    // 空闲期：仅 1 次终态
    expect(statsBroadcasts()).toHaveLength(1);

    // 转活跃：恢复广播
    globalStat = { downloadSpeed: '1024', uploadSpeed: '0', numActive: '1' };
    await advanceTick();
    const afterActive = statsBroadcasts();
    expect(afterActive).toHaveLength(2);
    expect(afterActive[1].data).toEqual(
      expect.objectContaining({ downloadSpeed: 1024, activeCount: 1 }),
    );

    // 活跃持续：每周期都广播
    await advanceTick();
    expect(statsBroadcasts()).toHaveLength(3);

    // 转回空闲：补发一次零值终态后静默
    globalStat = { downloadSpeed: '0', uploadSpeed: '0', numActive: '0' };
    await advanceTick();
    const afterIdle = statsBroadcasts();
    expect(afterIdle).toHaveLength(4);
    expect(afterIdle[3].data).toEqual(
      expect.objectContaining({ downloadSpeed: 0, activeCount: 0 }),
    );
    await advanceTick();
    await advanceTick();
    expect(statsBroadcasts()).toHaveLength(4);
  });

  it('静默期间采样与累积器仍正常落盘（不丢失历史数据）', async () => {
    Aria2Monitor.start(client as never);
    await advanceTick();
    const samplesAfterFirst = mockStore.insertSample.mock.calls.length;
    expect(samplesAfterFirst).toBeGreaterThan(0);
    await advanceTick();
    await advanceTick();
    // 静默只跳过广播，insertSample 照常落盘
    expect(mockStore.insertSample.mock.calls.length).toBeGreaterThan(
      samplesAfterFirst,
    );
  });
});
