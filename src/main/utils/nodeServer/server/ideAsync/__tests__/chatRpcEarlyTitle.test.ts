/**
 * 会话标题首条消息播种纯判定逻辑测试。
 * 依赖经注入隔离，不触达真实快照存储与模型调用。
 */

import { seedThreadTitle, type ThreadTitleSeedDeps } from '../threadTitleSeed';

/** 默认占位标题（与 chatRpc DEFAULT_THREAD_TITLE 同值） */
const DEFAULT_TITLE = '新会话';

/** 被测线程最小视图 */
interface TestThreadTarget {
  title: string;
  titleSource?: string;
}

/** 构造注入依赖（记录副作用调用） */
function makeDeps(overrides: Partial<ThreadTitleSeedDeps> = {}): ThreadTitleSeedDeps {
  return {
    defaultTitle: DEFAULT_TITLE,
    deriveAutoTitle: (text: string) => `auto:${text}`,
    persist: jest.fn(),
    upgrade: jest.fn(),
    ...overrides,
  };
}

describe('seedThreadTitle 首条消息标题播种', () => {
  it('首条用户消息即占位并触发一次异步升级', () => {
    const target: TestThreadTarget = { title: DEFAULT_TITLE, titleSource: undefined };
    const deps = makeDeps();

    const seeded = seedThreadTitle({ target, userText: '帮我重构登录模块', modelId: 'model-a' }, deps);

    expect(seeded).toBe(true);
    expect(target.title).toBe('auto:帮我重构登录模块');
    expect(target.titleSource).toBe('auto');
    expect(deps.persist).toHaveBeenCalledTimes(1);
    expect(deps.upgrade).toHaveBeenCalledTimes(1);
    expect(deps.upgrade).toHaveBeenCalledWith('帮我重构登录模块', 'model-a');
  });

  it('已手动命名的线程不覆盖', () => {
    const target: TestThreadTarget = { title: DEFAULT_TITLE, titleSource: 'manual' };
    const deps = makeDeps();

    const seeded = seedThreadTitle({ target, userText: '新消息' }, deps);

    expect(seeded).toBe(false);
    expect(target.title).toBe(DEFAULT_TITLE);
    expect(target.titleSource).toBe('manual');
    expect(deps.persist).not.toHaveBeenCalled();
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  it('标题已非默认占位时不重复触发', () => {
    const target: TestThreadTarget = { title: '已有标题', titleSource: 'auto' };
    const deps = makeDeps();

    const seeded = seedThreadTitle({ target, userText: '第二条消息' }, deps);

    expect(seeded).toBe(false);
    expect(target.title).toBe('已有标题');
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  it('线程缺失或用户文本为空时 no-op', () => {
    const deps = makeDeps();

    expect(seedThreadTitle({ target: undefined, userText: '有内容' }, deps)).toBe(false);
    expect(seedThreadTitle({ target: { title: DEFAULT_TITLE }, userText: '   ' }, deps)).toBe(false);
    expect(deps.persist).not.toHaveBeenCalled();
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  it('modelId 原样透传给升级回调', () => {
    const target: TestThreadTarget = { title: DEFAULT_TITLE };
    const deps = makeDeps();

    seedThreadTitle({ target, userText: '带模型', modelId: 'model-x' }, deps);

    expect(deps.upgrade).toHaveBeenCalledWith('带模型', 'model-x');
  });
});
