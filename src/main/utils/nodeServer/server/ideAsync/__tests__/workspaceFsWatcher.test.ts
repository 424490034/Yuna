/**
 * workspaceFsWatcher 测试 — 业主窗口集合（同根多窗口取并集）与按业主定向广播。
 *
 * 覆盖：同根多窗口只建一个 watcher / 解除单个业主不误关他人监听 / 窗口释放仅命中本窗口根 /
 * 文件事件按业主窗口定向广播 / 忽略目录事件不广播。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 广播调用记录（mock yunaAppWindow，避免拉入 electron 运行时） */
const mockBroadcast = jest.fn();
/** 索引失效调用记录（验证路径级/整根失效分流） */
const mockInvalidate = jest.fn();
const mockInvalidateMany = jest.fn();

/** 待抛出的 watcher 创建异常队列（验证 ENOSPC 降级） */
const mockWatchFailures: unknown[] = [];

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: (...args: unknown[]) => mockBroadcast(...args),
}));

jest.mock('../../../../aiRuntime/ide/chat/workspaceFileIndexSingleton', () => ({
  invalidateWorkspaceFileIndex: (...args: unknown[]) => mockInvalidate(...args),
  invalidateWorkspaceFileIndexMany: (...args: unknown[]) => mockInvalidateMany(...args),
}));

/** 假 watcher 句柄（记录 close 次数并保留事件回调供手动触发） */
type FakeWatcher = {
  close: jest.Mock;
  on: jest.Mock;
  emit: (filename: string | null) => void;
  emitError: (error: unknown) => void;
};

/** 本次测试创建的假 watcher 序列 */
const fakeWatchers: FakeWatcher[] = [];

jest.mock('node:fs', () => ({
  ...jest.requireActual('node:fs'),
  watch: jest.fn((_abs: string, _opts: unknown, cb: (event: string, filename: string | null) => void) => {
    const failure = mockWatchFailures.shift();
    if (failure) {
      throw failure;
    }
    let errorHandler: ((error: unknown) => void) | null = null;
    const watcher: FakeWatcher = {
      close: jest.fn(),
      on: jest.fn((eventName: string, handler: (error: unknown) => void) => {
        if (eventName === 'error') {
          errorHandler = handler;
        }
      }),
      emit: (filename) => cb('change', filename),
      emitError: (error) => {
        if (errorHandler) {
          errorHandler(error);
        }
      },
    };
    fakeWatchers.push(watcher);
    return watcher;
  }),
}));

import {
  ENOSPC_COOLDOWN_MS,
  HOT_LANE_DEBOUNCE_MS,
  MAX_WATCH_PENDING_PATHS,
  WATCH_MAX_WAIT_MS,
  closeAllWorkspaceWatchers,
  releaseWorkspaceWatchers,
  syncWorkspaceWatchers,
} from '../workspaceFsWatcher';

/** 构造 folder 摘要条目 */
function entry(absPath: string, rootKey = 'main') {
  return { rootKey, absPath };
}

beforeEach(() => {
  mockBroadcast.mockReset();
  mockInvalidate.mockReset();
  mockInvalidateMany.mockReset();
  mockWatchFailures.length = 0;
  fakeWatchers.length = 0;
  (fs.watch as unknown as jest.Mock).mockClear();
  closeAllWorkspaceWatchers();
  fakeWatchers.length = 0;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('业主窗口集合（同根多窗口取并集）', () => {
  it('同一根被多窗口监听只建一个 watcher，解除单个业主不关闭', () => {
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    syncWorkspaceWatchers([entry('D:/proj')], 'win-b');
    expect(fs.watch).toHaveBeenCalledTimes(1);
    // info win-a 切走：仅解除自身业主，watcher 保留（win-b 仍需要）
    syncWorkspaceWatchers([], 'win-a');
    expect(fakeWatchers[0].close).not.toHaveBeenCalled();
    // info 最后一个业主释放 → 关闭
    releaseWorkspaceWatchers('win-b');
    expect(fakeWatchers[0].close).toHaveBeenCalledTimes(1);
  });

  it('releaseWorkspaceWatchers 仅命中本窗口拥有的根', () => {
    syncWorkspaceWatchers([entry('D:/a')], 'win-a');
    syncWorkspaceWatchers([entry('D:/b')], 'win-b');
    releaseWorkspaceWatchers('win-a');
    expect(fakeWatchers[0].close).toHaveBeenCalledTimes(1);
    expect(fakeWatchers[1].close).not.toHaveBeenCalled();
  });

  it('无窗口身份的 legacy 同步：集合外根直接关闭', () => {
    syncWorkspaceWatchers([entry('D:/a'), entry('D:/b')]);
    expect(fakeWatchers).toHaveLength(2);
    syncWorkspaceWatchers([entry('D:/a')]);
    expect(fakeWatchers[1].close).toHaveBeenCalledTimes(1);
    expect(fakeWatchers[0].close).not.toHaveBeenCalled();
  });
});

describe('文件事件定向广播', () => {
  it('按业主窗口集合广播（同根多窗口都在集合内）', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    syncWorkspaceWatchers([entry('D:/proj')], 'win-b');
    fakeWatchers[0].emit('src/index.ts');
    jest.advanceTimersByTime(500);
    expect(mockBroadcast).toHaveBeenCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['src/index.ts'] },
      { winIds: new Set(['win-a', 'win-b']) },
    );
  });

  it('忽略目录内事件不广播', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    fakeWatchers[0].emit('node_modules/pkg/index.js');
    jest.advanceTimersByTime(500);
    expect(mockBroadcast).not.toHaveBeenCalled();
    expect(mockInvalidateMany).not.toHaveBeenCalled();
  });
});

describe('路径级失效与有界聚合', () => {
  it('同窗口内多次事件合并为一次路径级失效（不再整根失效）', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    const watcher = fakeWatchers[0];
    watcher.emit('src/a.ts');
    // info 热路径去抖触发前补入第二个路径，验证同批合并
    jest.advanceTimersByTime(HOT_LANE_DEBOUNCE_MS - 10);
    watcher.emit('src/b.ts');
    jest.advanceTimersByTime(HOT_LANE_DEBOUNCE_MS);
    const expected = [
      path.normalize(path.join('D:/proj', 'src/a.ts')),
      path.normalize(path.join('D:/proj', 'src/b.ts')),
    ];
    expect(mockInvalidateMany).toHaveBeenCalledTimes(1);
    expect(mockInvalidateMany).toHaveBeenCalledWith(expect.arrayContaining(expected));
    expect(mockInvalidate).not.toHaveBeenCalled();
    // info 广播携带相对路径，供下游按子树刷新
    expect(mockBroadcast).toHaveBeenCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['src/a.ts', 'src/b.ts'] },
      { winIds: new Set(['win-a']) },
    );
  });

  it('缺失文件名回退整根失效', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    fakeWatchers[0].emit(null);
    jest.advanceTimersByTime(500);
    expect(mockInvalidate).toHaveBeenCalledWith(path.normalize('D:/proj'));
    expect(mockInvalidateMany).not.toHaveBeenCalled();
    expect(mockBroadcast).toHaveBeenCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: [] },
      { winIds: new Set(['win-a']) },
    );
  });

  it('待聚合路径超界时丢弃明细并回退整根失效', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    const watcher = fakeWatchers[0];
    for (let i = 0; i <= MAX_WATCH_PENDING_PATHS; i += 1) {
      watcher.emit(`src/f${i}.ts`);
    }
    jest.advanceTimersByTime(500);
    expect(mockInvalidate).toHaveBeenCalledWith(path.normalize('D:/proj'));
    expect(mockInvalidateMany).not.toHaveBeenCalled();
  });
});

describe('优先级车道', () => {
  it('编辑器热路径先于后台路径 flush', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    const watcher = fakeWatchers[0];
    // info 先入后台路径，再入编辑器热路径：热路径应先行广播
    watcher.emit('assets/blob.png');
    watcher.emit('src/app.ts');
    jest.advanceTimersByTime(HOT_LANE_DEBOUNCE_MS);
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenNthCalledWith(
      1,
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['src/app.ts'] },
      { winIds: new Set(['win-a']) },
    );
    jest.advanceTimersByTime(500);
    expect(mockBroadcast).toHaveBeenCalledTimes(2);
    expect(mockBroadcast).toHaveBeenNthCalledWith(
      2,
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['assets/blob.png'] },
      { winIds: new Set(['win-a']) },
    );
  });

  it('同一路径重复事件只失效一次', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    const watcher = fakeWatchers[0];
    watcher.emit('src/app.ts');
    watcher.emit('src/app.ts');
    watcher.emit('src/app.ts');
    jest.advanceTimersByTime(HOT_LANE_DEBOUNCE_MS);
    expect(mockInvalidateMany).toHaveBeenCalledTimes(1);
    expect(mockInvalidateMany.mock.calls[0][0]).toHaveLength(1);
    expect(mockBroadcast).toHaveBeenCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['src/app.ts'] },
      { winIds: new Set(['win-a']) },
    );
  });
});

describe('1s 强制 flush', () => {
  it('持续事件下按最大等待上限 flush，并保留全部路径', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    const watcher = fakeWatchers[0];
    const step = WATCH_MAX_WAIT_MS / 10;
    // info 每 step 一个后台事件，安静窗口始终被重置，只能靠 1s 上限兜底
    for (let i = 0; i < 10; i += 1) {
      watcher.emit(`assets/f${i}.bin`);
      jest.advanceTimersByTime(step);
    }
    expect(mockInvalidateMany).toHaveBeenCalledTimes(1);
    const flushed = mockInvalidateMany.mock.calls[0][0] as string[];
    expect(flushed).toHaveLength(10);
    expect(flushed).toContain(path.normalize(path.join('D:/proj', 'assets/f0.bin')));
    expect(flushed).toContain(path.normalize(path.join('D:/proj', 'assets/f9.bin')));
    // info 超时后不得再叠加一次重复整根失效
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
});

/** 构造 watcher 句柄超限异常（ENOSPC） */
function enospcError(): NodeJS.ErrnoException {
  const error = new Error('ENOSPC: System limit for number of file watchers reached') as NodeJS.ErrnoException;
  error.code = 'ENOSPC';
  return error;
}

describe('ENOSPC 降级与冷却', () => {
  it('创建 watcher 遇 ENOSPC 不崩溃，降级轮询并按冷却补整根信号，恢复后可继续监听', () => {
    jest.useFakeTimers();
    mockWatchFailures.push(enospcError());
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    expect(fakeWatchers).toHaveLength(0);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledWith(path.normalize('D:/proj'));
    expect(mockBroadcast).toHaveBeenCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: [] },
      { winIds: new Set(['win-a']) },
    );

    // info 冷却期内不重试，也不重复整根信号
    jest.advanceTimersByTime(ENOSPC_COOLDOWN_MS - 1);
    expect(fs.watch).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);

    // info 冷却结束后轮询重试；仍失败时补一次整根信号（两次信号间隔不小于冷却）
    mockWatchFailures.push(enospcError());
    jest.advanceTimersByTime(1);
    expect(fs.watch).toHaveBeenCalledTimes(2);
    expect(mockInvalidate).toHaveBeenCalledTimes(2);

    // info 下一次冷却后重试成功，恢复监听并补整根信号兜底
    jest.advanceTimersByTime(ENOSPC_COOLDOWN_MS);
    expect(fs.watch).toHaveBeenCalledTimes(3);
    expect(fakeWatchers).toHaveLength(1);
    expect(mockInvalidate).toHaveBeenCalledTimes(3);

    // info 恢复后事件重新可用
    fakeWatchers[0].emit('src/app.ts');
    jest.advanceTimersByTime(HOT_LANE_DEBOUNCE_MS);
    expect(mockBroadcast).toHaveBeenLastCalledWith(
      'yuna-shell:workspaceFsChanged',
      { rootKey: 'main', paths: ['src/app.ts'] },
      { winIds: new Set(['win-a']) },
    );
  });

  it('运行中 watcher 报 ENOSPC 同样降级且不崩溃', () => {
    jest.useFakeTimers();
    syncWorkspaceWatchers([entry('D:/proj')], 'win-a');
    expect(fakeWatchers).toHaveLength(1);
    fakeWatchers[0].emitError(enospcError());
    expect(fakeWatchers[0].close).toHaveBeenCalledTimes(1);
    expect(mockInvalidate).toHaveBeenCalledWith(path.normalize('D:/proj'));
    // info 已进入轮询重建，冷却前不再触发新 watcher
    jest.advanceTimersByTime(ENOSPC_COOLDOWN_MS - 1);
    expect(fs.watch).toHaveBeenCalledTimes(1);
  });
});
