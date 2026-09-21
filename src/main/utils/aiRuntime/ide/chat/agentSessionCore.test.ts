/**
 * agentSessionCore 单元测试 — 快照派生 / 孤儿 reconcile / 防抖推送
 */
import {
  createDebouncedSync,
  deriveFinishedEntry,
  deriveStartedEntry,
  reconcileOrphanEntries,
  type IdeAgentSessionEntry,
} from './agentSessionCore';

/** 构造既有条目（覆盖默认值的快捷工厂） */
function makeEntry(overrides: Partial<IdeAgentSessionEntry> = {}): IdeAgentSessionEntry {
  return {
    id: 'thread-1',
    threadId: 'thread-1',
    status: 'running',
    lastInputSummary: '',
    lastOutputSummary: '',
    lastResultSummary: '',
    lastError: null,
    startedAt: 1000,
    updatedAt: 1000,
    closedAt: null,
    ...overrides,
  };
}

describe('deriveStartedEntry', () => {
  it('派生 running 条目并摘要化输入', () => {
    const entry = deriveStartedEntry(
      'thread-1',
      { lastUserText: '帮我看下  package.json\n\n依赖', lastAssistantText: '' },
      2000,
    );
    expect(entry).toEqual({
      id: 'thread-1',
      threadId: 'thread-1',
      status: 'running',
      lastInputSummary: '帮我看下 package.json 依赖',
      lastOutputSummary: '',
      lastResultSummary: '',
      lastError: null,
      startedAt: 2000,
      updatedAt: 2000,
      closedAt: null,
    });
  });

  it('超长输入截断加省略号', () => {
    const long = 'a'.repeat(300);
    const entry = deriveStartedEntry('t', { lastUserText: long, lastAssistantText: '' }, 1);
    expect(entry.lastInputSummary.length).toBeLessThanOrEqual(201);
    expect(entry.lastInputSummary.endsWith('…')).toBe(true);
  });
});

describe('deriveFinishedEntry', () => {
  it('completed：写入输出与结果摘要、closedAt', () => {
    const prev = makeEntry();
    const entry = deriveFinishedEntry(prev, {
      threadId: 'thread-1',
      outcome: 'completed',
      sample: { lastUserText: '问题', lastAssistantText: '回答正文' },
      now: 3000,
    });
    expect(entry.status).toBe('completed');
    expect(entry.lastOutputSummary).toBe('回答正文');
    expect(entry.lastResultSummary).toBe('回答正文');
    expect(entry.lastError).toBeNull();
    expect(entry.startedAt).toBe(1000);
    expect(entry.updatedAt).toBe(3000);
    expect(entry.closedAt).toBe(3000);
  });

  it('failed：写入错误信息', () => {
    const prev = makeEntry();
    const entry = deriveFinishedEntry(prev, {
      threadId: 'thread-1',
      outcome: 'failed',
      error: '模型未配置',
      sample: { lastUserText: '问题', lastAssistantText: '' },
      now: 3000,
    });
    expect(entry.status).toBe('failed');
    expect(entry.lastError).toBe('模型未配置');
    expect(entry.lastResultSummary).toBe('模型未配置');
  });

  it('aborted：状态收敛为独立 stopped、结果摘要为已中止、保留既有错误', () => {
    const prev = makeEntry({ lastError: '旧错误' });
    const entry = deriveFinishedEntry(prev, {
      threadId: 'thread-1',
      outcome: 'aborted',
      sample: { lastUserText: '', lastAssistantText: '部分输出' },
      now: 3000,
    });
    expect(entry.status).toBe('stopped');
    expect(entry.lastResultSummary).toBe('已中止');
    expect(entry.lastError).toBe('旧错误');
    expect(entry.lastOutputSummary).toBe('部分输出');
  });

  it('prev 缺失时以 running 条目引导（兜底完整性）', () => {
    const entry = deriveFinishedEntry(undefined, {
      threadId: 'thread-9',
      outcome: 'completed',
      sample: { lastUserText: 'q', lastAssistantText: 'a' },
      now: 5000,
    });
    expect(entry.id).toBe('thread-9');
    expect(entry.threadId).toBe('thread-9');
    expect(entry.startedAt).toBe(5000);
    expect(entry.status).toBe('completed');
  });
});

describe('reconcileOrphanEntries', () => {
  it('running/waiting_input 条目被 reconcile 为 failed', () => {
    const updates = reconcileOrphanEntries(
      {
        a: makeEntry({ id: 'a', threadId: 'a', status: 'running' }),
        b: makeEntry({ id: 'b', threadId: 'b', status: 'completed', closedAt: 99 }),
        c: makeEntry({ id: 'c', threadId: 'c', status: 'waiting_input' }),
      },
      7000,
    );
    expect(updates.map((u) => u.key).sort()).toEqual(['a', 'c']);
    for (const u of updates) {
      expect(u.entry.status).toBe('failed');
      expect(u.entry.lastError).toBe('应用重启导致会话中断');
      expect(u.entry.closedAt).toBe(7000);
    }
  });

  it('无孤儿时返回空数组', () => {
    const updates = reconcileOrphanEntries(
      { b: makeEntry({ status: 'completed', closedAt: 1 }) },
      1,
    );
    expect(updates).toEqual([]);
  });
});

describe('createDebouncedSync', () => {
  /** 手动时钟（fake timers 替代，避免依赖 jest.useFakeTimers 与注入 API 冲突） */
  function manualClock() {
    const pending: Array<{ fn: () => void; at: number }> = [];
    let now = 0;
    return {
      setTimeout: (fn: () => void, ms: number) => {
        pending.push({ fn, at: now + ms });
        return pending.length;
      },
      clearTimeout: () => undefined,
      /** 推进时钟并触发到期回调 */
      advance(ms: number) {
        now += ms;
        for (let i = pending.length - 1; i >= 0; i--) {
          if (pending[i].at <= now) {
            const item = pending[i];
            pending.splice(i, 1);
            item.fn();
          }
        }
      },
    };
  }

  it('同 key 连续触发仅推送最新值一次', () => {
    const clock = manualClock();
    const pushed: Array<{ key: string; value: number }> = [];
    const sync = createDebouncedSync<number>(250, (k, v) => pushed.push({ key: k, value: v }), clock);
    sync('t1', 1);
    clock.advance(100);
    sync('t1', 2);
    clock.advance(100);
    sync('t1', 3);
    clock.advance(250);
    expect(pushed).toEqual([{ key: 't1', value: 3 }]);
  });

  it('不同 key 互不干扰', () => {
    const clock = manualClock();
    const pushed: Array<{ key: string; value: number }> = [];
    const sync = createDebouncedSync<number>(250, (k, v) => pushed.push({ key: k, value: v }), clock);
    sync('t1', 1);
    sync('t2', 2);
    clock.advance(250);
    expect(pushed.map((p) => p.key).sort()).toEqual(['t1', 't2']);
  });
});
