// info 轮内产出队列内核单测：批量聚合、流式/空闲分派、陈旧丢弃、回执结算、惰性抽干
import {
  ASIDE_COMMIT,
  YieldQueue,
  type AsideSettlement,
  type IdleInjection,
} from '../asyncYieldQueue';

/** 构造批量消息的最小形状 */
type Built = { text: string };

describe('asyncYieldQueue 内核', () => {
  it('未注册种类入队时回执立即拒绝', async () => {
    const queue = new YieldQueue<Built>({
      isStreaming: () => false,
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    await expect(queue.enqueueWithReceipt('nope', 'x')).rejects.toThrow();
  });

  it('流式刷新：把批量消息注入当前轮并确认回执', async () => {
    const injected: Array<{ kind: string; message: Built }> = [];
    const queue = new YieldQueue<Built>({
      isStreaming: () => true,
      injectStreaming: (kind, message) => injected.push({ kind, message }),
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    queue.register<string>('k', { build: (survivors) => ({ text: survivors.join(',') }) });
    const receipt = queue.enqueueWithReceipt<string>('k', 'a');
    await queue.flush('streaming');
    expect(injected).toEqual([{ kind: 'k', message: { text: 'a' } }]);
    await expect(receipt).resolves.toBeUndefined();
  });

  it('空闲刷新：同一种类多条合并为一条批量消息并确认回执', async () => {
    let idleRun: (() => Promise<void>) | null = null;
    const idle: Array<IdleInjection<Built>> = [];
    const queue = new YieldQueue<Built>({
      isStreaming: () => false,
      injectIdle: async (items) => {
        idle.push(...items);
      },
      scheduleIdleFlush: (run) => {
        idleRun = run;
      },
    });
    queue.register<string>('k', { build: (survivors) => ({ text: survivors.join('|') }) });
    const receipt = queue.enqueueWithReceipt<string>('k', 'a');
    queue.enqueue('k', 'b');
    expect(idleRun).not.toBeNull();
    await idleRun!();
    expect(idle.map((item) => item.message)).toEqual([{ text: 'a|b' }]);
    await expect(receipt).resolves.toBeUndefined();
  });

  it('陈旧条目在构建时被丢弃并拒绝回执（存活条目照常投递）', async () => {
    const injected: Built[] = [];
    const queue = new YieldQueue<Built>({
      isStreaming: () => true,
      injectStreaming: (_kind, message) => injected.push(message),
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    queue.register<string>('k', {
      isStale: (entry) => entry === 'stale',
      build: (survivors) => ({ text: survivors.join(',') }),
    });
    const staleReceipt = queue.enqueueWithReceipt<string>('k', 'stale');
    const okReceipt = queue.enqueueWithReceipt<string>('k', 'ok');
    await queue.flush('streaming');
    await expect(staleReceipt).rejects.toThrow();
    await expect(okReceipt).resolves.toBeUndefined();
    expect(injected).toEqual([{ text: 'ok' }]);
  });

  it('hasDeliverable 过滤陈旧条目', () => {
    const queue = new YieldQueue<Built>({
      isStreaming: () => false,
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    queue.register<string>('k', {
      isStale: (entry) => entry === 'stale',
      build: (survivors) => ({ text: survivors.join(',') }),
    });
    queue.enqueue('k', 'stale');
    expect(queue.has('k')).toBe(true);
    expect(queue.hasDeliverable('k')).toBe(false);
    queue.enqueue('k', 'ok');
    expect(queue.hasDeliverable('k')).toBe(true);
  });

  it('drainLazy：先抽干再惰性构建，确认钩子结算回执', async () => {
    const queue = new YieldQueue<Built>({
      isStreaming: () => false,
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    queue.register<string>('k', { build: (survivors) => ({ text: survivors.join(',') }) });
    const receipt = queue.enqueueWithReceipt<string>('k', 'x');
    const thunks = queue.drainLazy();
    // info 抽干即移除：队列已空
    expect(queue.has('k')).toBe(false);
    expect(thunks).toHaveLength(1);
    const message = thunks[0]();
    expect(message).toEqual({ text: 'x' });
    (message as AsideSettlement)[ASIDE_COMMIT]?.();
    await expect(receipt).resolves.toBeUndefined();
  });

  it('clear 丢弃待投递条目并拒绝回执', async () => {
    const queue = new YieldQueue<Built>({
      isStreaming: () => true,
      injectStreaming: () => undefined,
      injectIdle: async () => undefined,
      scheduleIdleFlush: () => undefined,
    });
    queue.register<string>('k', { build: (survivors) => ({ text: survivors.join(',') }) });
    const receipt = queue.enqueueWithReceipt<string>('k', 'x');
    queue.clear('k');
    await expect(receipt).rejects.toThrow();
    expect(queue.has('k')).toBe(false);
  });
});
