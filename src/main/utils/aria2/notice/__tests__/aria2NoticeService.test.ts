import type EngineClient from '../../core/EngineClient';
import { DownloadNoticeService } from '../aria2NoticeService';
import type { PetDownloadNoticePayload } from '../../../petDesktop/petIdeEventBridge';

/** 通知列表 */
type Notice = Omit<PetDownloadNoticePayload, 'type'>;

/** 引擎状态桩 */
interface FakeState {
  /** 活动任务 */
  active: unknown[];
  /** 等待任务 */
  waiting: unknown[];
  /** 停止任务 */
  stopped: unknown[];
  /** 是否模拟失败 */
  fail: boolean;
}

/** 创建引擎客户端桩 */
const createClient = (state: FakeState): EngineClient =>
  ({
    fetchActiveTaskList: async () => {
      if (state.fail) {
        throw new Error('rpc down');
      }
      return state.active;
    },
    fetchWaitingTaskList: async () => {
      if (state.fail) {
        throw new Error('rpc down');
      }
      return state.waiting;
    },
    fetchStoppedTaskList: async () => {
      if (state.fail) {
        throw new Error('rpc down');
      }
      return state.stopped;
    },
  }) as unknown as EngineClient;

/** 冲刷 Promise 微任务 */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

/** 创建服务 */
const createService = (
  state: FakeState,
  emit: jest.Mock<void, [Notice]>,
): DownloadNoticeService =>
  new DownloadNoticeService({
    getEngineClient: () => createClient(state),
    emit,
    pollIntervalMs: 100,
    aggregateWindowMs: 20,
  });

describe('DownloadNoticeService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('启动时建立基线，不补发历史完成任务', async () => {
    const state: FakeState = {
      active: [{ gid: 'a', status: 'active' }],
      waiting: [],
      stopped: [{ gid: 'old', status: 'complete' }],
      fail: false,
    };
    const emit = jest.fn<void, [Notice]>();
    const service = createService(state, emit);
    service.start();
    await flush();
    expect(emit).not.toHaveBeenCalled();

    state.active = [];
    state.stopped = [
      { gid: 'a', status: 'complete', files: [{ path: 'D:/demo/a.bin' }] },
      { gid: 'old', status: 'complete' },
    ];
    await jest.advanceTimersByTimeAsync(100);
    await jest.advanceTimersByTimeAsync(20);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'task',
      ok: true,
      title: '下载完成',
      body: 'a.bin',
    });
    service.stop();
  });

  it('同一任务终态只通知一次', async () => {
    const state: FakeState = {
      active: [{ gid: 'a', status: 'active' }],
      waiting: [],
      stopped: [],
      fail: false,
    };
    const emit = jest.fn<void, [Notice]>();
    const service = createService(state, emit);
    service.start();
    await flush();

    state.active = [];
    state.stopped = [{ gid: 'a', status: 'complete', files: [{ path: 'a.bin' }] }];
    await jest.advanceTimersByTimeAsync(120);
    expect(emit).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(120);
    expect(emit).toHaveBeenCalledTimes(1);
    service.stop();
  });

  it('连续两次轮询失败后通知引擎异常，恢复后通知一次', async () => {
    const state: FakeState = {
      active: [],
      waiting: [],
      stopped: [],
      fail: true,
    };
    const emit = jest.fn<void, [Notice]>();
    const service = createService(state, emit);
    service.start();
    await flush();
    expect(emit).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(100);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'engine',
      ok: false,
      title: '下载引擎连接异常',
    });

    state.fail = false;
    await jest.advanceTimersByTimeAsync(100);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls[1][0]).toMatchObject({
      kind: 'engine',
      ok: true,
      title: '下载引擎已恢复',
    });
    service.stop();
  });

  it('批量操作部分失败生成部分失败通知', () => {
    const state: FakeState = {
      active: [],
      waiting: [],
      stopped: [],
      fail: false,
    };
    const emit = jest.fn<void, [Notice]>();
    const service = createService(state, emit);

    service.notifyOperation({
      action: 'pause',
      ok: false,
      count: 2,
      failedCount: 1,
      error: '任务不存在',
    });

    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'operation',
      ok: false,
      title: '暂停任务部分失败',
    });
    expect(emit.mock.calls[0][0].body).toContain('成功 2 个，失败 1 个');
  });
});
