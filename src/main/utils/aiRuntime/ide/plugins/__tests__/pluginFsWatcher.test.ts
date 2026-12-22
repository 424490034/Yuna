/**
 * @jest-environment node
 */
/**
 * pluginFsWatcher 测试 — 递归监听、防抖/最大等待聚合、忽略过滤与降级重建。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** HMR 批次入队调用记录 */
const mockRunHmrBatch = jest.fn(() => Promise.resolve());

jest.mock('../pluginHmrTransaction', () => ({
  runPluginHmrBatchQueued: (...args: unknown[]) => mockRunHmrBatch(...(args as [])),
}));

jest.mock('../cordis/cordisActivation', () => ({
  listCordisActivations: () => [],
}));

jest.mock('../pluginRuntimeController', () => ({
  listPluginActivations: () => [],
}));

/** 假 watcher 句柄（记录 close 并保留事件回调供手动触发） */
type FakeWatcher = {
  close: jest.Mock;
  on: jest.Mock;
  emit: (filename: string | null) => void;
  emitError: (error: unknown) => void;
};

/** 本次测试创建的假 watcher 序列 */
const fakeWatchers: FakeWatcher[] = [];

/** 待抛出的 watcher 创建异常队列（验证 ENOSPC 降级） */
const mockWatchFailures: unknown[] = [];

jest.mock('node:fs', () => ({
  ...jest.requireActual('node:fs'),
  watch: jest.fn((_root: string, _opts: unknown, cb: (event: string, filename: string | null) => void) => {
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
  MAX_PLUGIN_WATCH_PENDING_PATHS,
  PLUGIN_WATCH_DEBOUNCE_MS,
  PLUGIN_WATCH_MAX_WAIT_MS,
  closeAllPluginFsWatchers,
  configurePluginFsWatcherProviders,
  isPluginDevHmrEnabled,
  syncPluginFsWatcherRoots,
} from '../pluginFsWatcher';
import {
  clearPluginFsSelfWriteSuppression,
  markPluginFsSelfWrite,
} from '../pluginFsSelfWrite';

/** 临时插件根目录 */
let userRoot: string;

/** 读取 HMR 批次入队调用参数（强类型视图） */
function readBatchCalls(): Array<[string[], { overflow?: boolean }]> {
  return mockRunHmrBatch.mock.calls as unknown as Array<[string[], { overflow?: boolean }]>;
}

beforeEach(() => {
  mockRunHmrBatch.mockClear();
  mockWatchFailures.length = 0;
  fakeWatchers.length = 0;
  clearPluginFsSelfWriteSuppression();
  (fs.watch as unknown as jest.Mock).mockClear();
  closeAllPluginFsWatchers();
  fakeWatchers.length = 0;
  userRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-fs-watcher-'));
  configurePluginFsWatcherProviders({
    getUserRoot: () => userRoot,
    getProjectRoots: () => [],
    invalidateScanCache: () => undefined,
  });
});

afterEach(() => {
  jest.useRealTimers();
  closeAllPluginFsWatchers();
  clearPluginFsSelfWriteSuppression();
  fs.rmSync(userRoot, { recursive: true, force: true });
});

describe('去抖聚合与忽略过滤', () => {
  it('同一文件连续事件只触发一次 HMR 批次', () => {
    jest.useFakeTimers();
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    watcher.emit('demo/lib/index.js');
    watcher.emit('demo/lib/index.js');
    watcher.emit('demo/lib/index.js');
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).toHaveBeenCalledTimes(1);
    const [files, options] = readBatchCalls()[0];
    expect(files).toEqual([path.normalize(path.join(userRoot, 'demo/lib/index.js'))]);
    expect(options.overflow).toBeFalsy();
  });

  it('忽略目录与临时/安装元数据文件不触发批次', () => {
    jest.useFakeTimers();
    const pluginDir = path.join(userRoot, 'demo');
    fs.mkdirSync(path.join(pluginDir, 'lib'), { recursive: true });
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    watcher.emit('demo/node_modules/pkg/index.js');
    watcher.emit('demo/.cache/a.js');
    watcher.emit('demo/.yuna-plugin.json');
    watcher.emit('demo/lib/index.js.123.tmp');
    // info 原子写产物（临时文件与占用回退备份）同样忽略，避免写元数据触发自重载循环
    watcher.emit('demo/.yuna-plugin.json.4321.0b6f2f0e-1c1a-4c1a-9d5f-2f6a7b8c9d0e.tmp');
    watcher.emit('demo/.yuna-plugin.json.4321.0b6f2f0e-1c1a-4c1a-9d5f-2f6a7b8c9d0e.bak');
    watcher.emit('demo/package.json.4321.0b6f2f0e-1c1a-4c1a-9d5f-2f6a7b8c9d0e.bak');
    // info Windows 递归 watch 对已有目录自身的 change 仅是子项写入副作用，不应单独触发批次
    watcher.emit('demo');
    watcher.emit('demo/lib');
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
  });

  it('宿主显式写回的 patch 路径在抑制窗口内不触发 HMR 批次', () => {
    jest.useFakeTimers();
    const pluginDir = path.join(userRoot, 'demo');
    const patchPath = path.join(pluginDir, 'cordis.patch.yml');
    fs.mkdirSync(path.join(pluginDir, 'lib'), { recursive: true });
    fs.writeFileSync(patchPath, '- insert: []\n', 'utf8');
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    markPluginFsSelfWrite(patchPath);
    watcher.emit('demo/cordis.patch.yml');
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
    // info 外部编辑（超过抑制窗口）仍正常触发批次
    jest.advanceTimersByTime(2000);
    watcher.emit('demo/cordis.patch.yml');
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).toHaveBeenCalledTimes(1);
  });

  it('持续事件受 1s 最大等待约束强制 flush', () => {
    jest.useFakeTimers();
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    const step = PLUGIN_WATCH_MAX_WAIT_MS / 10;
    for (let i = 0; i < 10; i += 1) {
      watcher.emit(`demo/lib/file-${i}.js`);
      jest.advanceTimersByTime(step - 10);
    }
    jest.advanceTimersByTime(100);
    expect(mockRunHmrBatch).toHaveBeenCalledTimes(1);
    const [files] = readBatchCalls()[0];
    expect(files.length).toBeGreaterThan(0);
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).toHaveBeenCalledTimes(1);
  });

  it('缺失文件名只记录诊断，不触发 HMR 批次', () => {
    jest.useFakeTimers();
    syncPluginFsWatcherRoots([userRoot]);
    fakeWatchers[0].emit(null);
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
  });

  it('路径超过聚合上限只丢弃本批，不触发全量重载', () => {
    jest.useFakeTimers();
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    for (let i = 0; i <= MAX_PLUGIN_WATCH_PENDING_PATHS; i += 1) {
      watcher.emit(`demo/lib/f-${i}.js`);
    }
    jest.advanceTimersByTime(PLUGIN_WATCH_DEBOUNCE_MS);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
  });

  it('开发态目录监听默认关闭，仅显式环境变量开启', () => {
    expect(isPluginDevHmrEnabled({})).toBe(false);
    expect(isPluginDevHmrEnabled({ YUNA_PLUGIN_DEV_HMR: '0' })).toBe(false);
    expect(isPluginDevHmrEnabled({ YUNA_PLUGIN_DEV_HMR: '1' })).toBe(true);
  });
});

describe('根同步与降级重建', () => {
  it('同步时关闭移除根并保留未变根', () => {
    syncPluginFsWatcherRoots([userRoot]);
    expect(fakeWatchers).toHaveLength(1);
    syncPluginFsWatcherRoots([]);
    expect(fakeWatchers[0].close).toHaveBeenCalledTimes(1);
  });

  it('不存在的目录不建立监听', () => {
    syncPluginFsWatcherRoots([path.join(userRoot, 'missing')]);
    expect(fs.watch).not.toHaveBeenCalled();
  });

  it('ENOSPC 创建失败时进入降级冷却并按冷却重建', () => {
    jest.useFakeTimers();
    const enospc = Object.assign(new Error('too many open files'), { code: 'ENOSPC' });
    mockWatchFailures.push(enospc);
    syncPluginFsWatcherRoots([userRoot]);
    // info 监听失败不再补全量重载批次
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
    const watcher = fakeWatchers[0];
    expect(watcher).toBeUndefined();
    // info 冷却到期重建成功，但不触发任何插件重载
    jest.advanceTimersByTime(15000);
    expect(fs.watch).toHaveBeenCalledTimes(2);
    expect(fakeWatchers).toHaveLength(1);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
  });

  it('watcher 运行期错误关闭句柄但不触发重载', () => {
    jest.useFakeTimers();
    syncPluginFsWatcherRoots([userRoot]);
    const watcher = fakeWatchers[0];
    watcher.emitError(Object.assign(new Error('fail'), { code: 'EMFILE' }));
    expect(watcher.close).toHaveBeenCalledTimes(1);
    expect(mockRunHmrBatch).not.toHaveBeenCalled();
  });
});
