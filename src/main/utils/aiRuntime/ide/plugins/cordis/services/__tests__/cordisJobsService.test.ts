/**
 * @jest-environment node
 */
// info cordis jobs 注册表测试：启动/读取/终止/等待/结算 first-wins/归属隔离。
import { createCordisJobsRegistry } from '../cordisJobsService';

describe('cordisJobsService', () => {
  it('启动后可见，结算后状态与输出可读', async () => {
    const jobs = createCordisJobsRegistry();
    let resolveDone: (value: { status: 'completed'; output: string }) => void = () => undefined;
    const id = jobs.start({
      kind: 'bash',
      label: 'echo hi',
      run: () => ({
        cancel: () => undefined,
        done: new Promise((resolve) => {
          resolveDone = resolve;
        }),
      }),
    });
    expect(jobs.list().map((job) => job.id)).toEqual([id]);
    expect(jobs.get(id).status).toBe('running');

    resolveDone({ status: 'completed', output: 'hi' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jobs.get(id).status).toBe('completed');
    const read = jobs.read(id);
    expect(read.text).toBe('hi');
    expect(read.snapshot.reported).toBe(true);
  });

  it('流式读取返回自上次读取以来的增量', () => {
    const jobs = createCordisJobsRegistry();
    let buffer = 'abc';
    const id = jobs.start({
      kind: 'bash',
      label: 'stream',
      run: () => ({
        cancel: () => undefined,
        done: new Promise(() => undefined),
        readOutput: () => buffer,
      }),
    });
    expect(jobs.read(id).text).toBe('abc');
    buffer = 'abcdef';
    expect(jobs.read(id).text).toBe('def');
    expect(jobs.read(id).text).toBe('');
  });

  it('终止幂等：活动任务返回 requested，已结算返回 already-finished', async () => {
    const jobs = createCordisJobsRegistry();
    let cancelled = 0;
    let settleDone: (value: { status: 'killed' }) => void = () => undefined;
    const id = jobs.start({
      kind: 'bash',
      label: 'sleep',
      run: () => ({
        cancel: () => {
          cancelled += 1;
          settleDone({ status: 'killed' });
        },
        done: new Promise((resolve) => {
          settleDone = resolve;
        }),
      }),
    });
    expect(jobs.kill(id, '用户取消')).toBe('requested');
    expect(cancelled).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jobs.kill(id)).toBe('already-finished');
  });

  it('等待任务结算，超时返回当前快照', async () => {
    const jobs = createCordisJobsRegistry();
    const id = jobs.start({
      kind: 'bash',
      label: 'never',
      run: () => ({
        cancel: () => undefined,
        done: new Promise(() => undefined),
      }),
    });
    const snapshot = await jobs.wait(id, 10);
    expect(snapshot.status).toBe('running');
  });

  it('完成监听器在结算时被通知（first-wins 只通知一次）', async () => {
    const jobs = createCordisJobsRegistry();
    const seen: string[] = [];
    jobs.onJobDone((snapshot) => {
      seen.push(snapshot.id);
    });
    let resolveDone: (value: { status: 'completed' }) => void = () => undefined;
    const id = jobs.start({
      kind: 'bash',
      label: 'once',
      run: () => ({
        cancel: () => undefined,
        done: new Promise((resolve) => {
          resolveDone = resolve;
        }),
      }),
    });
    resolveDone({ status: 'completed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([id]);
  });

  it('可见集变化监听器：订阅即通知，登记/终止/结算各触发一次', async () => {
    const jobs = createCordisJobsRegistry();
    const owners: Array<string | undefined> = [];
    jobs.onJobsChanged((owner) => {
      owners.push(owner);
    });
    // info 订阅即时通知一次
    expect(owners).toEqual([undefined]);
    const id = jobs.start({
      kind: 'bash',
      label: 'observed',
      ownerSession: 'thread-a',
      run: () => ({ cancel: () => undefined, done: new Promise(() => undefined) }),
    });
    expect(owners).toEqual([undefined, 'thread-a']);
    jobs.kill(id);
    expect(owners).toEqual([undefined, 'thread-a', 'thread-a']);
  });

  it('可见集变化观察者抛错不影响其他观察者', () => {
    const jobs = createCordisJobsRegistry();
    const seen: number[] = [];
    jobs.onJobsChanged(() => {
      throw new Error('boom');
    });
    jobs.onJobsChanged(() => {
      seen.push(1);
    });
    jobs.start({
      kind: 'bash',
      label: 'x',
      run: () => ({ cancel: () => undefined, done: new Promise(() => undefined) }),
    });
    expect(seen.length).toBeGreaterThan(0);
  });

  it('取消订阅后不再收到可见集变化', () => {
    const jobs = createCordisJobsRegistry();
    let count = 0;
    const off = jobs.onJobsChanged(() => {
      count += 1;
    });
    off();
    const before = count;
    jobs.start({
      kind: 'bash',
      label: 'x',
      run: () => ({ cancel: () => undefined, done: new Promise(() => undefined) }),
    });
    expect(count).toBe(before);
  });

  it('归属隔离：有归属任务只对归属方可见，无归属任务对任意可见', () => {
    const jobs = createCordisJobsRegistry();
    jobs.start({
      kind: 'bash',
      label: 'owned',
      ownerSession: 'thread-a',
      run: () => ({ cancel: () => undefined, done: new Promise(() => undefined) }),
    });
    jobs.start({
      kind: 'bash',
      label: 'unowned',
      run: () => ({ cancel: () => undefined, done: new Promise(() => undefined) }),
    });
    expect(jobs.list('thread-a').map((job) => job.label)).toEqual(['owned', 'unowned']);
    expect(jobs.list('thread-b').map((job) => job.label)).toEqual(['unowned']);
  });

  it('未知任务读取 fail-loud', () => {
    const jobs = createCordisJobsRegistry();
    expect(() => jobs.get('bash-999')).toThrow(/unknown job/);
  });

  it('run 抛错时按失败结算，不留下悬挂记录', async () => {
    const jobs = createCordisJobsRegistry();
    const id = jobs.start({
      kind: 'bash',
      label: 'boom',
      run: () => {
        throw new Error('spawn failed');
      },
    });
    expect(jobs.get(id).status).toBe('failed');
    expect(jobs.get(id).detail).toContain('spawn failed');
  });

  it('生产方 done reject 时按失败结算', async () => {
    const jobs = createCordisJobsRegistry();
    const id = jobs.start({
      kind: 'bash',
      label: 'reject',
      run: () => ({
        cancel: () => undefined,
        done: Promise.reject(new Error('producer broke')),
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jobs.get(id).status).toBe('failed');
  });
});
