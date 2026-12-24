// info 知识库进度响应归一化 + 进度事件过滤测试
import {
  normalizeProgressItem,
  normalizeProgressList,
  subscribeKnowledgeProgress,
} from '../../../../../../agent-chat/src/apis/knowledgeProgress';
import type { KnowledgeJobProgress } from '../../../../../../agent-chat/src/apis/knowledgeTypes';

/** 进度夹具 */
const job: KnowledgeJobProgress = {
  jobId: 'job-1',
  type: 'scan',
  baseId: 38,
  status: 'running',
  progress: 50,
  updatedAt: 1,
};

describe('knowledgeProgress 响应归一化', () => {
  it('直接数组原样返回', () => {
    expect(normalizeProgressList([job])).toEqual([job]);
  });

  it('解包旧式数组响应信封', () => {
    expect(normalizeProgressList({ code: 200, data: [job] })).toEqual([job]);
  });

  it('异常列表结构回退空数组', () => {
    expect(normalizeProgressList({ code: 200, data: null })).toEqual([]);
    expect(normalizeProgressList(undefined)).toEqual([]);
  });

  it('直接进度对象原样返回', () => {
    expect(normalizeProgressItem(job)).toEqual(job);
  });

  it('解包旧式单对象响应信封', () => {
    expect(normalizeProgressItem({ code: 200, data: job })).toEqual(job);
  });

  it('空进度与异常结构回退 null', () => {
    expect(normalizeProgressItem({ code: 200, data: null })).toBeNull();
    expect(normalizeProgressItem(undefined)).toBeNull();
  });
});

describe('subscribeKnowledgeProgress 进度事件过滤', () => {
  /** 捕获的 IPC 监听器 */
  let listeners: Array<(payload: unknown) => void> = [];
  /** 取消订阅桩 */
  const unsubscribe = jest.fn();

  beforeEach(() => {
    listeners = [];
    unsubscribe.mockReset();
    window.electron = {
      ipcRenderer: {
        on: jest.fn((_channel: unknown, listener: (payload: unknown) => void) => {
          listeners.push(listener);
          return unsubscribe;
        }),
      },
    } as unknown as typeof window.electron;
  });

  afterEach(() => {
    window.electron = undefined;
  });

  it('命中同一知识库时回调，取消订阅调用底层清理', () => {
    const onChange = jest.fn();
    const off = subscribeKnowledgeProgress({ baseId: 38 }, onChange);

    listeners[0]?.({ baseId: 38, jobId: 'job-1', status: 'running', progress: 50 });
    expect(onChange).toHaveBeenCalledTimes(1);

    off();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('其他知识库或知识项不回调', () => {
    const onChange = jest.fn();
    subscribeKnowledgeProgress({ baseId: 38 }, onChange);
    subscribeKnowledgeProgress({ baseId: 38, itemId: 'item-1' }, onChange);

    // info 第一个订阅只关心知识库，第二个还要求 itemId 匹配
    listeners[0]?.({ baseId: 39 });
    listeners[1]?.({ baseId: 38, itemId: 'item-2' });
    expect(onChange).not.toHaveBeenCalled();

    listeners[0]?.({ baseId: 38 });
    listeners[1]?.({ baseId: 38, itemId: 'item-1' });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('无 electron 注入时返回可安全调用的空清理函数', () => {
    window.electron = undefined;
    const off = subscribeKnowledgeProgress({ baseId: 38 }, jest.fn());
    expect(() => off()).not.toThrow();
  });
});
