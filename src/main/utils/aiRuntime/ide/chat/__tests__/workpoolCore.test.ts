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
});
