// info workpoolCore 单测：入队/并发上限/空闲复用/状态/关闭/排空 + 批量消息与结果解析
import {
  WorkPool,
  WorkPoolRegistry,
  buildWorkPoolBatchMessage,
  parseWorkPoolBatchResults,
  type WorkPoolBatchOutcome,
  type WorkPoolHost,
} from '../workpoolCore';

/** 空转若干微任务，让派发链推进 */
async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
}

interface FakeHost {
  host: WorkPoolHost;
  pending: Array<{
    resolve: (outcome: WorkPoolBatchOutcome) => void;
    workerId: string;
    batchId: string;
    first: boolean;
    items: readonly { id: string; index: number; text: string }[];
  }>;
  cancelled: string[];
  workerCount: () => number;
}

/** 可控派发宿主：dispatchBatch 悬停，由测试显式结算 */
function makeHost(limit: number, freshAgents = false): FakeHost {
  let workerSeq = 0;
  const pending: FakeHost['pending'] = [];
  const cancelled: string[] = [];
  const host: WorkPoolHost = {
    limit: () => limit,
    freshAgents: () => freshAgents,
    createWorker: async () => {
      workerSeq += 1;
      return `w${workerSeq}`;
    },
    dispatchBatch: (args) =>
      new Promise<WorkPoolBatchOutcome>((resolve) => {
        pending.push({ resolve, ...args });
      }),
    cancelWorker: (id) => {
      cancelled.push(id);
    },
  };
  return { host, pending, cancelled, workerCount: () => workerSeq };
}

describe('buildWorkPoolBatchMessage / parseWorkPoolBatchResults', () => {
  it('消息列出条目 id 与结果块契约', () => {
    const message = buildWorkPoolBatchMessage({
      poolName: 'p',
      batchId: 'b1',
      items: [
        { id: 'p#1', index: 1, text: 'do A' },
        { id: 'p#2', index: 2, text: 'do B' },
      ],
    });
    expect(message).toContain('1. [p#1] do A');
    expect(message).toContain('2. [p#2] do B');
    expect(message).toContain('### ITEM <itemId>');
  });

  it('解析各 item 结果块', () => {
    const text = ['### ITEM p#1', 'result A', '### ITEM p#2', 'result B'].join('\n');
    expect(parseWorkPoolBatchResults(text, ['p#1', 'p#2'])).toEqual({
      'p#1': 'result A',
      'p#2': 'result B',
    });
  });

  it('忽略非目标 id 且容忍缺失', () => {
    const text = '### ITEM other\nx\n### ITEM p#1\ny';
    expect(parseWorkPoolBatchResults(text, ['p#1', 'p#2'])).toEqual({
      'p#1': 'y',
    });
  });
});

describe('WorkPool 派发', () => {
  it('push 返回项 id 并派发到新 worker', async () => {
    const { host, pending } = makeHost(2);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    const ids = pool.push(['a', 'b']);
    expect(ids).toEqual(['p#1', 'p#2']);
    await flush();
    expect(pending.length).toBe(2);
    expect(pool.status().items.running).toBe(2);
  });

  it('并发上限：limit=1 时第二项排队复用同一 worker', async () => {
    const { host, pending } = makeHost(1);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    expect(pending.length).toBe(1);
    expect(pool.status().agents.length).toBe(1);
    expect(pool.status().items.queued).toBe(1);
    pending[0].resolve({ ok: true, output: 'done a', results: { 'p#1': 'ra' } });
    await flush();
    expect(pending.length).toBe(2);
    expect(pending[1].workerId).toBe('w1');
    expect(pending[1].first).toBe(false);
    expect(pending[1].items[0].id).toBe('p#2');
  });

  it('空闲 worker 优先复用', async () => {
    const { host, pending } = makeHost(2);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a']);
    await flush();
    pending[0].resolve({ ok: true, output: 'a', results: {} });
    await flush();
    pool.push(['b']);
    await flush();
    expect(pending[1].workerId).toBe('w1');
  });

  it('freshAgents：每项新建 worker', async () => {
    const { host, pending } = makeHost(5, true);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a']);
    await flush();
    pending[0].resolve({ ok: true, output: 'a', results: {} });
    await flush();
    pool.push(['b']);
    await flush();
    expect(pending[1].workerId).toBe('w2');
  });

  it('失败批次回收排队项并移除 worker', async () => {
    const { host, pending } = makeHost(1);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    pending[0].resolve({ ok: false, output: '', results: {}, error: 'boom' });
    await flush();
    expect(pool.status().items.failed).toBe(1);
    expect(pool.peek().pending).toBe(1);
  });

  it('close 取消未派发项并终止运行中 worker', async () => {
    const { host, cancelled } = makeHost(1);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    const dropped = pool.close().dropped;
    expect(dropped).toEqual(['p#2']);
    expect(pool.status().closed).toBe(true);
    expect(cancelled).toContain('w1');
  });

  it('waitForDrain 在全部结算后 resolve', async () => {
    const { host, pending } = makeHost(2);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    const drained = pool.waitForDrain();
    pending.forEach((p) => p.resolve({ ok: true, output: 'x', results: {} }));
    await drained;
    expect(pool.status().items.completed).toBe(2);
  });

  it('close 后失败批次不再重新入队 stranded 项', async () => {
    const { host, pending } = makeHost(1);
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    // info close 取消未派发项并终止运行中 worker
    pool.close();
    pending[0].resolve({ ok: false, output: '', results: {}, aborted: true });
    await flush();
    await pool.waitForDrain();
    expect(pool.status().items.cancelled).toBeGreaterThanOrEqual(2);
    expect(pool.peek().pending).toBe(0);
    // info stranded 项不得产生新的派发
    expect(pending.length).toBe(1);
  });

  it('属主中止信号自动关闭池并取消运行中 worker', async () => {
    const controller = new AbortController();
    const { host, pending, cancelled } = makeHost(1);
    const pool = new WorkPool(host, {
      name: 'p',
      ownerId: 't1',
      signal: controller.signal,
    });
    pool.push(['a', 'b']);
    await flush();
    controller.abort();
    expect(pool.status().closed).toBe(true);
    expect(cancelled).toContain('w1');
    // info 中止后批次结算 aborted：stranded 项不重新派发
    pending[0].resolve({ ok: false, output: '', results: {}, aborted: true });
    await flush();
    await pool.waitForDrain();
    expect(pool.peek().pending).toBe(0);
    expect(pending.length).toBe(1);
  });

  it('worker 创建期间关闭：running 项收敛为 cancelled，waitForDrain 不挂起', async () => {
    let resolveWorker: (id: string) => void = () => undefined;
    const cancelled: string[] = [];
    const host: WorkPoolHost = {
      limit: () => 1,
      createWorker: () =>
        new Promise<string>((resolve) => {
          resolveWorker = resolve;
        }),
      dispatchBatch: async () => ({ ok: true, output: '', results: {} }),
      cancelWorker: (id) => {
        cancelled.push(id);
      },
    };
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a']);
    await flush();
    // info 项已置 running、worker 尚未创建完成时关闭池
    expect(pool.status().items.running).toBe(1);
    pool.close();
    resolveWorker('w1');
    await flush();
    await pool.waitForDrain();
    expect(pool.status().items.cancelled).toBe(1);
    expect(cancelled).toContain('w1');
  });

  it('worker 创建失败时 running 项落 failed，waitForDrain 不挂起', async () => {
    let workerSeq = 0;
    const host: WorkPoolHost = {
      limit: () => 2,
      freshAgents: () => false,
      createWorker: async () => {
        workerSeq += 1;
        if (workerSeq === 1) {
          throw new Error('gate rejected');
        }
        return `w${workerSeq}`;
      },
      dispatchBatch: async () => ({ ok: true, output: 'x', results: {} }),
      cancelWorker: () => undefined,
    };
    const pool = new WorkPool(host, { name: 'p', ownerId: 't1' });
    pool.push(['a', 'b']);
    await flush();
    await pool.waitForDrain();
    expect(pool.status().items.failed).toBe(1);
    expect(pool.status().items.completed).toBe(1);
  });
});

describe('WorkPoolRegistry', () => {
  it('重名抛错 / 取回 / 按属主释放', () => {
    WorkPoolRegistry.resetForTests();
    const registry = WorkPoolRegistry.global();
    const { host } = makeHost(2);
    const pool = registry.create(host, { name: 'p', ownerId: 't1' });
    expect(pool.name).toBe('p');
    expect(() => registry.create(host, { name: 'p', ownerId: 't1' })).toThrow();
    // info 不同属主同名互不冲突
    const other = registry.create(host, { name: 'p', ownerId: 't2' });
    expect(registry.get('t1', 'p')).toBe(pool);
    expect(registry.get('t2', 'p')).toBe(other);
    registry.releaseOwner('t1');
    expect(registry.get('t1', 'p')).toBeUndefined();
    expect(registry.get('t2', 'p')).toBe(other);
    registry.releaseAll();
    expect(registry.get('t2', 'p')).toBeUndefined();
  });

  it('releaseOwner 关闭属主全部池并解除中止信号绑定', () => {
    WorkPoolRegistry.resetForTests();
    const registry = WorkPoolRegistry.global();
    const controller = new AbortController();
    const { host } = makeHost(2);
    const pool = registry.create(host, {
      name: 'p',
      ownerId: 't1',
      signal: controller.signal,
    });
    expect(pool.ownerId).toBe('t1');
    registry.releaseOwner('t1');
    expect(pool.status().closed).toBe(true);
    expect(registry.get('t1', 'p')).toBeUndefined();
    // info 关闭后信号再触发不得报错/复活池
    expect(() => controller.abort()).not.toThrow();
    expect(registry.get('t1', 'p')).toBeUndefined();
  });
});
