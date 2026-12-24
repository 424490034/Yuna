// Jest（CJS）无法解析 import.meta：mock 构建注入的 DEV 标记（与仓库既有范式一致）
jest.mock('../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: true }));

// localStore 桩：Map 后备的开关存储（debugLog 经 readLocal 读开关键）
const storeMock = new Map<string, unknown>();
jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
  readLocal: (key: string) => storeMock.get(key),
  writeLocal: (key: string, value: unknown) => {
    storeMock.set(key, value);
  },
  removeLocal: (key: string) => {
    storeMock.delete(key);
  },
}));

/** 开关键（与实现保持一致） */
const STORAGE_KEY = 'YUNA_DEBUG_LOG';

/** 折叠窗口时长（与实现保持一致） */
const WINDOW_MS = 1000;

/** console.log 收集器 */
let calls: unknown[][];
let logSpy: jest.SpyInstance;

/** 本用例的被测函数（resetModules 后重新装载的新实例） */
let debugLogImpl: typeof import('../../../../../../agent-chat/src/utils/debugLog')['debugLog'];

beforeEach(async () => {
  // 重置模块注册表：debugLog 模块内有 enabledCache 折叠状态等模块级缓存，
  // 逐用例重新加载保证互不污染（jest.mock 工厂在 resetModules 后仍然生效）
  jest.resetModules();
  storeMock.clear();
  jest.useFakeTimers();
  calls = [];
  logSpy = jest.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    calls.push(args);
  });
  storeMock.set(STORAGE_KEY, '1');
  // 重新加载被测模块（拿到启用缓存干净的新实例）
  const mod = await import('../../../../../../agent-chat/src/utils/debugLog');
  debugLogImpl = mod.debugLog;
});

afterEach(() => {
  storeMock.delete(STORAGE_KEY);
  logSpy.mockRestore();
  jest.useRealTimers();
});

describe('debugLog 开关', () => {
  it('开关关闭时完全不输出', () => {
    storeMock.delete(STORAGE_KEY);
    debugLogImpl('[perf] muted');
    jest.advanceTimersByTime(WINDOW_MS + 100);
    expect(calls).toHaveLength(0);
  });

  it('开关打开时正常输出', () => {
    debugLogImpl('[perf] hello', 1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(['[perf] hello', 1]);
  });
});

describe('debugLog 折叠', () => {
  it('首参带 [tag]：窗口期内重复只打印首次 + 汇总一次', () => {
    debugLogImpl('[perf] render a=1');
    debugLogImpl('[perf] render a=2');
    debugLogImpl('[perf] render a=3');
    expect(calls).toHaveLength(1);
    jest.advanceTimersByTime(WINDOW_MS + 10);
    expect(calls).toHaveLength(2);
    expect(String(calls[1][0])).toBe('[perf] (x3 in 1000ms)');
  });

  it('不同 tag 各自独立折叠（仅重复的 tag 产生汇总）', () => {
    // perf 重复 2 次 → 1 条首次 + 1 条汇总；threads 单次 → 仅首次，无汇总
    debugLogImpl('[perf] a', 1);
    debugLogImpl('[perf] a2', 1);
    debugLogImpl('[threads] b', 2);
    expect(calls).toHaveLength(2);
    jest.advanceTimersByTime(WINDOW_MS + 10);
    // 只有重复的 [perf] 产生汇总行
    expect(calls.filter((c) => String(c[0]).includes('(x2 in'))).toHaveLength(1);
    expect(calls.filter((c) => String(c[0]).startsWith('[threads]'))).toHaveLength(1);
  });

  it('无 [tag] 前缀：逐条输出不折叠', () => {
    debugLogImpl('plain one');
    debugLogImpl('plain two');
    expect(calls).toHaveLength(2);
    jest.advanceTimersByTime(WINDOW_MS + 10);
    expect(calls).toHaveLength(2);
  });

  it('窗口结束后再次输出：进入新窗口正常打印', () => {
    debugLogImpl('[perf] first');
    jest.advanceTimersByTime(WINDOW_MS + 10);
    debugLogImpl('[perf] second');
    expect(calls.filter((c) => String(c[0]) === '[perf] second')).toHaveLength(1);
  });

  it('非字符串首参 / 畸形 tag：立即输出不折叠', () => {
    debugLogImpl(123, 'x');
    debugLogImpl('[', 'y');
    debugLogImpl('[]', 'z');
    expect(calls).toHaveLength(3);
  });
});
