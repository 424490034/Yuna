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
};

/** 本次测试创建的假 watcher 序列 */
const fakeWatchers: FakeWatcher[] = [];

jest.mock('node:fs', () => ({
  ...jest.requireActual('node:fs'),
  watch: jest.fn((_abs: string, _opts: unknown, cb: (event: string, filename: string | null) => void) => {
    const watcher: FakeWatcher = {
      close: jest.fn(),
      on: jest.fn(),
      emit: (filename) => cb('change', filename),
    };
    fakeWatchers.push(watcher);
    return watcher;
  }),
}));

import {
  MAX_WATCH_PENDING_PATHS,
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
    jest.advanceTimersByTime(100);
    watcher.emit('src/b.ts');
    jest.advanceTimersByTime(500);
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
