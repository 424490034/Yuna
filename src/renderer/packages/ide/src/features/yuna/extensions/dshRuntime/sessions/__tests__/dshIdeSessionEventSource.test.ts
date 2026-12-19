/** IDE 持久事件页到 DSH 公开事件窗口的连续性与并发回归。 */
import { DshIdeSessionEventSource, type DshIdeSessionEventHost } from '../dshIdeSessionEventSource';

/** 创建一条可被协议严格校验的持久测试事件。 */
function event(seq: number): { readonly type: 'event'; readonly event: {
  readonly type: string; readonly seq: number; readonly time: number; readonly data: Record<string, never>;
} } {
  return { type: 'event', event: { type: 'x-test-event', seq, time: seq, data: {} } };
}

/** 返回一个连续持久事件页成功响应。 */
function page(seqs: readonly number[], hasMore: boolean): unknown {
  return { ok: true, window: { entries: seqs.map(event), hasMore } };
}

/** 等待已排队的 Promise 回调全部执行。 */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
}

/** 构造测试宿主，并按调用顺序返回预设响应。 */
function host(responses: readonly unknown[]): { host: DshIdeSessionEventHost; invoke: jest.Mock } {
  const queue = [...responses];
  const invoke = jest.fn(async () => {
    if (queue.length === 0) throw new Error('unexpected invoke');
    return queue.shift();
  });
  return {
    host: {
      invoke,
      subscribeChat: () => () => undefined,
    },
    invoke,
  };
}

describe('DshIdeSessionEventSource', () => {
  it('并发 loadOlder 共享同一在途请求，并在成功后只发布一次', async () => {
    let resolveOlder: ((value: unknown) => void) | undefined;
    const invoke = jest.fn()
      .mockResolvedValueOnce(page([4], true))
      .mockImplementationOnce(() => new Promise(resolve => { resolveOlder = resolve; }));
    const source = new DshIdeSessionEventSource('thread-1', {
      invoke, subscribeChat: () => () => undefined,
    });
    const unsubscribe = source.subscribe(() => undefined);
    await flush();
    const before = source.getSnapshot();

    const first = source.loadOlder();
    const second = source.loadOlder();
    expect(invoke).toHaveBeenCalledTimes(2);
    resolveOlder?.(page([2, 3], false));
    await Promise.all([first, second]);

    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([2, 3, 4]);
    expect(source.getSnapshot().hasMore).toBe(false);
    expect(source.getSnapshot().revision).toBe(before.revision + 1);
    unsubscribe();
  });

  it('deferConsumption 只保留非空页；真实空页会同步标记历史耗尽', async () => {
    const { host: sourceHost } = host([page([4], true), page([], false)]);
    const source = new DshIdeSessionEventSource('thread-1', sourceHost);
    const unsubscribe = source.subscribe(() => undefined);
    await flush();

    await source.loadOlder({ deferConsumption: true });
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([4]);
    expect(source.getSnapshot().hasMore).toBe(true);
    expect(source.consumeOlder()).toBe(true);
    expect(source.getSnapshot().hasMore).toBe(false);
    unsubscribe();
  });

  it('loadThrough 合并连续页并在失败前保留已经读取的较早前缀', async () => {
    const { host: sourceHost, invoke } = host([
      page([4, 5], true),
      page([2, 3], true),
      page([0, 1], false),
    ]);
    const source = new DshIdeSessionEventSource('thread-1', sourceHost);
    const unsubscribe = source.subscribe(() => undefined);
    await flush();

    await source.loadThrough(0);
    expect(invoke).toHaveBeenCalledWith('dsh:readSessionEvents', {
      threadId: 'thread-1', fromSeq: 0, limit: 4,
    });
    expect(invoke).toHaveBeenCalledWith('dsh:readSessionEvents', {
      threadId: 'thread-1', fromSeq: 0, limit: 2,
    });
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(source.getSnapshot().hasMore).toBe(false);
    unsubscribe();
  });

  it('并发跳转把共享目标下调到更早序号', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    const tail = Array.from({ length: 500 }, (_, index) => index + 700);
    const middle = Array.from({ length: 500 }, (_, index) => index + 200);
    const head = Array.from({ length: 200 }, (_, index) => index);
    const invoke = jest.fn()
      .mockResolvedValueOnce(page(tail, true))
      .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(page(head, false));
    const source = new DshIdeSessionEventSource('thread-1', {
      invoke, subscribeChat: () => () => undefined,
    });
    const unsubscribe = source.subscribe(() => undefined);
    await flush();

    const farther = source.loadThrough(500);
    const nearer = source.loadThrough(0);
    expect(nearer).toBe(farther);
    resolveFirst?.(page(middle, true));
    await farther;
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([
      ...head, ...middle, ...tail,
    ]);
    unsubscribe();
  });

  it('无进展却仍声称有历史时停止循环并允许后续重试', async () => {
    const invoke = jest.fn()
      .mockResolvedValueOnce(page([4], true))
      .mockResolvedValueOnce(page([], true))
      .mockResolvedValueOnce(page([0, 1, 2, 3], false));
    const source = new DshIdeSessionEventSource('thread-1', {
      invoke, subscribeChat: () => () => undefined,
    });
    const unsubscribe = source.subscribe(() => undefined);
    await flush();

    await source.loadThrough(0);
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([4]);
    await source.loadThrough(0);
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(source.getSnapshot().hasMore).toBe(false);
    unsubscribe();
  });

  it('最后一个观察者离开后丢弃旧代际页，并在重连后从新基线继续', async () => {
    let resolveOld: ((value: unknown) => void) | undefined;
    const invoke = jest.fn()
      .mockResolvedValueOnce(page([4], true))
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce(page([6], true));
    const source = new DshIdeSessionEventSource('thread-1', {
      invoke, subscribeChat: () => () => undefined,
    });
    const first = source.subscribe(() => undefined);
    await flush();
    const oldLoad = source.loadOlder();
    first();
    resolveOld?.(page([0, 1, 2, 3], false));
    await oldLoad;

    const second = source.subscribe(() => undefined);
    await flush();
    expect(source.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([6]);
    second();
  });
});
