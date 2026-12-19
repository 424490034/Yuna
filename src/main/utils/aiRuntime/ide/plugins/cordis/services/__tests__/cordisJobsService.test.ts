/**
 * @jest-environment node
 */
// info cordis jobs 注册表测试：生命周期、输出环、拉取泵、事件流、归属隔离与清理。
import { createCordisJobsRegistry, IdeCordisJobError } from '../cordisJobsService';
import type {
  IdeCordisJobEvent,
  IdeCordisJobHooks,
  IdeCordisJobOutcome,
  IdeCordisJobsHostContext,
  IdeCordisJobSpec,
  IdeCordisJobView,
} from '../cordisJobsService.types';

/** 测试代理 */
interface FakeAgent {
  id: string;
  session: { append: jest.Mock };
  ctx?: { effect: (callback: () => unknown, label?: string) => unknown };
}

/** 受控生产方 */
interface ControlledProducer {
  hooks: IdeCordisJobHooks;
  resolve: (outcome: IdeCordisJobOutcome) => void;
  reject: (error: Error) => void;
  cancel: jest.Mock;
}

/**
 * 构造测试用宿主上下文
 *
 * @param agents 代理表
 * @returns 宿主上下文与诊断记录
 */
function createHost(agents?: Map<string, FakeAgent>): {
  host: IdeCordisJobsHostContext;
  warn: jest.Mock;
  cleanups: Array<() => unknown>;
} {
  const warn = jest.fn();
  const cleanups: Array<() => unknown> = [];
  const host: IdeCordisJobsHostContext = {
    get: (name) => {
      if (name !== 'agents' || agents === undefined) {
        return undefined;
      }
      return { get: (id: string) => agents.get(id) };
    },
    effect: (callback, label) => {
      if (label === 'jobs teardown') {
        cleanups.push(callback());
      }
      return () => undefined;
    },
    warn,
  };
  return { host, warn, cleanups };
}

/**
 * 构造可手动结算的受控生产方
 *
 * @returns 受控生产方
 */
function createProducer(): ControlledProducer {
  let resolve: (outcome: IdeCordisJobOutcome) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const done = new Promise<IdeCordisJobOutcome>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const cancel = jest.fn();
  return { hooks: { cancel, done }, resolve, reject, cancel };
}

/**
 * 构造带受控生产方的启动声明
 *
 * @param producer 受控生产方
 * @param overrides 覆盖字段
 * @returns 启动声明
 */
function specOf(
  producer: ControlledProducer,
  overrides: Partial<IdeCordisJobSpec> = {},
): IdeCordisJobSpec {
  return {
    kind: 'bash',
    label: 'echo hi',
    run: () => producer.hooks,
    ...overrides,
  };
}

/**
 * 等待微任务刷新
 *
 * @returns 微任务刷新完成
 */
async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('cordisJobsService', () => {
  it('启动后可见，注册期追加保留，结算结果只交付一次', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const producer = createProducer();
    const id = jobs.start({
      kind: 'pwsh',
      label: 'Get-ChildItem',
      outputLimitBytes: 4096,
      toolCall: { callId: 'call-1', rootCallId: 'root-1' },
      run: (job) => {
        expect(job.id).not.toBe('');
        job.append('staged');
        return producer.hooks;
      },
    });
    const initial = jobs.get(id);
    expect(initial).toMatchObject({
      id,
      kind: 'pwsh',
      label: 'Get-ChildItem',
      status: 'running',
      outputLimitBytes: 4096,
    });
    expect(initial.output).toEqual({ total: 6, earliest: 0 });
    expect(id.startsWith('pwsh-')).toBe(true);

    const first = jobs.read(id);
    expect(first.chunks.map((chunk) => chunk.text)).toEqual(['staged']);
    expect(first.job.status).toBe('running');
    expect(jobs.read(id).chunks).toEqual([]);

    producer.resolve({ status: 'completed', detail: 'exit code: 0', exitCode: 0, result: 'done' });
    await flushMicrotasks();
    const settled = jobs.get(id);
    expect(settled.status).toBe('completed');
    expect(settled.exitCode).toBe(0);
    expect(settled.detail).toBe('exit code: 0');
    expect(typeof settled.finishedAt).toBe('number');

    const readOnce = jobs.read(id);
    expect(readOnce.result).toBe('done');
    expect(readOnce.job.status).toBe('completed');
    expect(jobs.read(id).result).toBeUndefined();
  });

  it('归属任务的会话日志记录注册与结算事件', async () => {
    const agent: FakeAgent = { id: 'session-a', session: { append: jest.fn() } };
    const agents = new Map([['session-a', agent]]);
    const { host } = createHost(agents);
    const jobs = createCordisJobsRegistry(host);
    const producer = createProducer();
    const id = jobs.start(
      specOf(producer, {
        owner: 'session-a',
        toolCall: { callId: 'call-1', rootCallId: 'root-1' },
      }),
    );
    expect(agent.session.append).toHaveBeenCalledWith('job/registered', {
      jobId: id,
      owner: 'session-a',
      kind: 'bash',
      label: 'echo hi',
      startedAt: expect.any(Number),
      toolCall: { callId: 'call-1', rootCallId: 'root-1' },
    });
    producer.resolve({ status: 'completed', detail: 'ok' });
    await flushMicrotasks();
    expect(agent.session.append).toHaveBeenCalledWith(
      'job/settled',
      expect.objectContaining({
        jobId: id,
        owner: 'session-a',
        status: 'completed',
        cause: 'producer',
        producerReported: true,
        detail: 'ok',
      }),
    );
  });

  it('拉取泵按节拍写入输出环，结算前做最后一次排空并记录落盘路径', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host, { pumpPollMs: 5 });
    const producer = createProducer();
    let outReads = 0;
    let errReads = 0;
    const id = jobs.start(
      specOf(producer, {
        output: [
          {
            channel: 'stdout',
            read: (fromByte) => {
              outReads += 1;
              if (fromByte === 0) {
                return { text: 'hello', nextOffset: 5, lossy: false, spillPath: '/tmp/out.log' };
              }
              return { text: '', nextOffset: fromByte, lossy: false, spillPath: '/tmp/out.log' };
            },
          },
          {
            channel: 'stderr',
            read: (fromByte) => {
              errReads += 1;
              if (fromByte === 0) {
                return { text: 'warn', nextOffset: 4, lossy: false };
              }
              return { text: '', nextOffset: fromByte, lossy: false };
            },
          },
        ],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(outReads).toBeGreaterThan(1);
    expect(errReads).toBeGreaterThan(1);
    const running = jobs.get(id);
    expect(running.output.spillPaths).toEqual(['/tmp/out.log']);
    expect(running.output.total).toBe(9);
    const nonConsuming = jobs.readAt(id, 0);
    expect(nonConsuming.chunks.map((chunk) => [chunk.channel, chunk.text])).toEqual([
      ['stdout', 'hello'],
      ['stderr', 'warn'],
    ]);
    expect(nonConsuming.next).toBe(9);
    expect(nonConsuming.lossy).toBe(false);
    // info readAt 不移动模型消费游标
    expect(jobs.read(id).chunks.map((chunk) => chunk.text)).toEqual(['hello', 'warn']);

    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
    expect(jobs.get(id).status).toBe('completed');
    expect(() => jobs.readAt(id, -1)).toThrow(/invalid output read offset/);
  });

  it('输出源抛错后视为耗尽，不阻塞任务结算', async () => {
    const { host, warn } = createHost();
    const jobs = createCordisJobsRegistry(host, { pumpPollMs: 5 });
    const producer = createProducer();
    let reads = 0;
    const id = jobs.start(
      specOf(producer, {
        output: [
          {
            read: () => {
              reads += 1;
              if (reads > 1) {
                throw new Error('source broken');
              }
              return { text: 'first', nextOffset: 5, lossy: false };
            },
          },
        ],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
    expect(jobs.get(id).status).toBe('completed');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('output source'));
    expect(jobs.read(id).chunks.map((chunk) => chunk.text)).toEqual(['first']);
  });

  it('活动环与结算环按上限裁剪并标记丢失', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host, { retainBytes: 4, settledRetainBytes: 4 });
    const producer = createProducer();
    const id = jobs.start({
      kind: 'bash',
      label: 'trim',
      run: (job) => {
        job.append('abcdef');
        return producer.hooks;
      },
    });
    const view = jobs.get(id);
    expect(view.output).toEqual({ total: 6, earliest: 2 });
    const at = jobs.readAt(id, 0);
    expect(at.lossy).toBe(true);
    expect(at.chunks).toEqual([{ at: 2, text: 'cdef', gapBefore: true }]);
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
  });

  it('终止转发原因，killed 结算合并原因，重复终止返回 already-finished', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const events: IdeCordisJobEvent[] = [];
    jobs.events.subscribe({ owners: 'all' }, (event) => events.push(event));
    const producer = createProducer();
    producer.cancel.mockImplementation(() => {
      producer.resolve({ status: 'killed', detail: 'signal: SIGTERM' });
    });
    const id = jobs.start(specOf(producer));
    expect(jobs.kill(id, undefined, '用户取消')).toBe('requested');
    expect(producer.cancel).toHaveBeenCalledWith('用户取消');
    expect(jobs.get(id).status).toBe('stopping');
    expect(events.map((event) => event.type)).toEqual(['registered', 'stopping']);
    await flushMicrotasks();
    expect(jobs.get(id).status).toBe('killed');
    expect(jobs.get(id).detail).toBe('signal: SIGTERM; 用户取消');
    expect(jobs.kill(id)).toBe('already-finished');
    expect(events.map((event) => event.type)).toEqual(['registered', 'stopping', 'settled', 'output']);
  });

  it('remove 移除已结算任务并广播 removed，活动任务拒绝移除', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const events: IdeCordisJobEvent[] = [];
    jobs.events.subscribe({ owners: 'all' }, (event) => events.push(event));
    const producer = createProducer();
    const id = jobs.start(specOf(producer));
    expect(() => jobs.remove(id)).toThrow(/still running/);
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
    jobs.remove(id);
    expect(jobs.list()).toEqual([]);
    expect(() => jobs.get(id)).toThrow(/unknown job/);
    expect(events.filter((event) => event.type === 'removed')).toHaveLength(1);
    expect(() => jobs.remove(id)).toThrow(/unknown job/);
  });

  it('wait 超时返回当前视图，结算时 awaited 只对在等调用方为真，中止等待抛 AbortError', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const settledEvents: Array<{ awaited: boolean }> = [];
    jobs.events.subscribe({ owners: 'all' }, (event) => {
      if (event.type === 'settled') {
        settledEvents.push({ awaited: event.awaited });
      }
    });
    const producer = createProducer();
    const id = jobs.start(specOf(producer));
    const timedOut = await jobs.wait(id, 10);
    expect(timedOut.status).toBe('running');

    const controller = new AbortController();
    const abortedWait = jobs.wait(id, 1000, undefined, controller.signal);
    controller.abort();
    await expect(abortedWait).rejects.toMatchObject({ name: 'AbortError' });

    const waiting = jobs.wait(id, 1000);
    producer.resolve({ status: 'completed' });
    const settled = await waiting;
    expect(settled.status).toBe('completed');
    expect(settledEvents).toEqual([{ awaited: true }]);
    // info 结算后 wait 仍返回终态投影，不重复广播 settled
    const after = await jobs.wait(id, 10);
    expect(after.status).toBe('completed');
    expect(settledEvents).toEqual([{ awaited: true }]);
    await expect(jobs.wait(id, 0)).rejects.toThrow(/invalid wait timeout/);
  });

  it('归属隔离：缺失代理注册表 / 代理不活跃 / 跨会话访问均拒绝', () => {
    const missingHost = createHost();
    const jobsWithoutRegistry = createCordisJobsRegistry(missingHost.host);
    const producer = createProducer();
    expect(() => jobsWithoutRegistry.start(specOf(producer, { owner: 'session-a' }))).toThrow(
      expect.objectContaining({ code: 'JOB_OWNER_REGISTRY_UNAVAILABLE' }),
    );

    const agents = new Map<string, FakeAgent>();
    const hostWithAgents = createHost(agents);
    const jobs = createCordisJobsRegistry(hostWithAgents.host);
    try {
      jobs.start(specOf(producer, { owner: 'session-a' }));
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(IdeCordisJobError);
      expect((error as IdeCordisJobError).code).toBe('JOB_OWNER_NOT_LIVE');
    }

    agents.set('session-a', { id: 'session-a', session: { append: jest.fn() } });
    const owned = jobs.start(specOf(producer, { owner: 'session-a' }));
    const unowned = jobs.start(specOf(createProducer()));
    expect(jobs.list('session-a').map((job) => job.id)).toEqual([owned, unowned]);
    expect(jobs.list('session-b').map((job) => job.id)).toEqual([unowned]);
    expect(() => jobs.get(owned, 'session-b')).toThrow(
      expect.objectContaining({ code: 'JOB_FOREIGN_SESSION' }),
    );
    expect(() => jobs.read(owned, 'session-b')).toThrow(/belongs to another session/);
    expect(() => jobs.kill(owned, 'session-b')).toThrow(/belongs to another session/);
    expect(() => jobs.remove(owned, 'session-b')).toThrow(/belongs to another session/);
    expect(jobs.get(unowned, 'session-b').id).toBe(unowned);
  });

  it('事件过滤：owner 过滤器接收归属任务与无归属任务，订阅者异常被隔离', () => {
    const agents = new Map<string, FakeAgent>([['session-a', { id: 'session-a', session: { append: jest.fn() } }]]);
    const { host, warn } = createHost(agents);
    const jobs = createCordisJobsRegistry(host);
    const forA: string[] = [];
    const forAll: string[] = [];
    const off = jobs.events.subscribe({ owner: 'session-a' }, (event) => {
      if (event.type === 'registered') {
        forA.push(event.job.kind + ':' + (event.job.owner ?? 'none'));
      }
    });
    jobs.events.subscribe({ owner: 'session-a' }, () => {
      throw new Error('listener boom');
    });
    jobs.events.subscribe({ owners: 'all' }, (event) => {
      if (event.type === 'registered') {
        forAll.push(event.job.id);
      }
    });
    const owned = jobs.start(specOf(createProducer(), { kind: 'bash', owner: 'session-a' }));
    const unowned = jobs.start(specOf(createProducer(), { kind: 'pwsh' }));
    expect(forA).toEqual(['bash:session-a', 'pwsh:none']);
    expect(forAll).toEqual([owned, unowned]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('event listener threw'));
    off();
    jobs.start(specOf(createProducer(), { kind: 'pty-send' }));
    expect(forA).toEqual(['bash:session-a', 'pwsh:none']);
  });

  it('进度写入在注册前保留、注册后广播、结算时清空', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const progress: Array<string | undefined> = [];
    jobs.events.subscribe({ owners: 'all' }, (event) => {
      if (event.type === 'progress' || event.type === 'registered') {
        progress.push(event.job.progress);
      }
    });
    const producer = createProducer();
    let handleRef: { updateProgress: (line: string) => void } | undefined;
    const id = jobs.start(
      specOf(producer, {
        run: (job) => {
          job.updateProgress('starting');
          handleRef = job;
          return producer.hooks;
        },
      }),
    );
    expect(jobs.get(id).progress).toBe('starting');
    expect(progress).toEqual(['starting']);
    handleRef?.updateProgress('2/10');
    expect(jobs.get(id).progress).toBe('2/10');
    expect(progress).toEqual(['starting', '2/10']);
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
    expect(jobs.get(id).progress).toBeUndefined();
  });

  it('参数校验、并发上限、run 抛错不登记、done reject 按失败结算', async () => {
    const { host, warn } = createHost();
    const jobs = createCordisJobsRegistry(host, { maxConcurrentJobsPerOwner: 1 });
    const producer = createProducer();
    expect(() => jobs.start(specOf(producer, { kind: '' }))).toThrow(/invalid job kind/);
    expect(() => jobs.start(specOf(producer, { label: '' }))).toThrow(/invalid job label/);
    expect(() => jobs.start(specOf(producer, { outputLimitBytes: 0 }))).toThrow(
      /invalid outputLimitBytes/,
    );
    expect(() =>
      jobs.start({
        kind: 'bash',
        label: 'boom',
        run: () => {
          throw new Error('spawn failed');
        },
      }),
    ).toThrow('spawn failed');
    expect(jobs.list()).toEqual([]);

    const first = jobs.start(specOf(producer));
    expect(() => jobs.start(specOf(createProducer()))).toThrow(
      expect.objectContaining({ code: 'JOB_LIMIT_REACHED' }),
    );
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
    const secondProducer = createProducer();
    const second = jobs.start(specOf(secondProducer));
    expect(second).not.toBe(first);
    secondProducer.resolve({ status: 'completed' });
    await flushMicrotasks();

    const rejecting = createProducer();
    const rejectedId = jobs.start(specOf(rejecting, { run: () => rejecting.hooks }));
    rejecting.reject(new Error('producer broke'));
    await flushMicrotasks();
    expect(jobs.get(rejectedId).status).toBe('failed');
    expect(jobs.get(rejectedId).detail).toContain('producer broke');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('producer done promise rejected'));
  });

  it('归属代理释放时取消并移除其任务，控制器挂接可重复摘除', async () => {
    const cleanups: Array<() => unknown> = [];
    const agent: FakeAgent = {
      id: 'session-a',
      session: { append: jest.fn() },
      ctx: {
        effect: (callback) => {
          cleanups.push(callback);
          return () => undefined;
        },
      },
    };
    const agents = new Map([['session-a', agent]]);
    const { host } = createHost(agents);
    const jobs = createCordisJobsRegistry(host);
    const producer = createProducer();
    producer.cancel.mockImplementation(() => {
      producer.resolve({ status: 'killed' });
    });
    const id = jobs.start(specOf(producer, { owner: 'session-a' }));
    expect(cleanups).toHaveLength(1);
    const disposer = cleanups[0]();
    expect(typeof disposer).toBe('function');
    await (disposer as () => Promise<void>)();
    expect(producer.cancel).toHaveBeenCalledWith('owner disposed');
    expect(jobs.list('session-a')).toEqual([]);
    expect(() => jobs.get(id, 'session-a')).toThrow(/unknown job/);

    const detach = jobs.attachController('extra');
    detach();
    detach();
    const later = createProducer();
    expect(jobs.start(specOf(later, { owner: 'session-a' }))).toBeTruthy();
  });

  it('服务卸载时取消全部活动任务并移除记录', async () => {
    const agents = new Map<string, FakeAgent>([
      ['session-a', { id: 'session-a', session: { append: jest.fn() } }],
    ]);
    const { host, cleanups } = createHost(agents);
    const jobs = createCordisJobsRegistry(host);
    const producer = createProducer();
    producer.cancel.mockImplementation(() => {
      producer.resolve({ status: 'killed' });
    });
    const id = jobs.start(specOf(producer, { owner: 'session-a' }));
    expect(cleanups).toHaveLength(1);
    const disposer = cleanups[0];
    expect(typeof disposer).toBe('function');
    await disposer();
    expect(jobs.list()).toEqual([]);
    expect(() => jobs.get(id, 'session-a')).toThrow(/unknown job/);
  });

  it('视图为全新对象且只包含定义字段', async () => {
    const { host } = createHost();
    const jobs = createCordisJobsRegistry(host);
    const producer = createProducer();
    const id = jobs.start(specOf(producer));
    const first: IdeCordisJobView = jobs.get(id);
    const second = jobs.get(id);
    expect(first).not.toBe(second);
    expect('owner' in first).toBe(false);
    expect('outputLimitBytes' in first).toBe(false);
    expect('progress' in first).toBe(false);
    expect('detail' in first).toBe(false);
    producer.resolve({ status: 'completed' });
    await flushMicrotasks();
  });
});
