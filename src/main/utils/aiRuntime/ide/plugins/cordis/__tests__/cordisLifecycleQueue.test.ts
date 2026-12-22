/**
 * @jest-environment node
 */
import {
  awaitCordisLifecycleSettled,
  enqueueCordisLifecycle,
} from '../cordisLifecycleQueue';

describe('cordisLifecycleQueue', () => {
  afterEach(async () => {
    await awaitCordisLifecycleSettled();
  });

  it('后提交任务等待前序任务完成后再执行', async () => {
    const events: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const first = enqueueCordisLifecycle('first', async () => {
      events.push('first-start');
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      events.push('first-end');
      return 'first';
    });
    const second = enqueueCordisLifecycle('second', async () => {
      events.push('second');
      return 'second';
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(['first-start']);
    releaseFirst?.();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);
    expect(events).toEqual(['first-start', 'first-end', 'second']);
  });

  it('队列任务内再次提交时内联执行，不等待自身造成死锁', async () => {
    const events: string[] = [];
    const outer = enqueueCordisLifecycle('outer', async () => {
      events.push('outer-start');
      const inner = await enqueueCordisLifecycle('inner', async () => {
        events.push('inner');
        return 'inner-result';
      });
      events.push('outer-end');
      return inner;
    });
    await expect(outer).resolves.toBe('inner-result');
    expect(events).toEqual(['outer-start', 'inner', 'outer-end']);
  });

  it('前序任务失败不阻断后续任务提交', async () => {
    const events: string[] = [];
    const failed = enqueueCordisLifecycle('failed', async () => {
      events.push('failed');
      throw new Error('boom');
    });
    const next = enqueueCordisLifecycle('next', async () => {
      events.push('next');
      return 'ok';
    });
    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
    expect(events).toEqual(['failed', 'next']);
  });

  it('队列任务内等待收敛直接返回，不自锁', async () => {
    const result = await enqueueCordisLifecycle('nested-await', async () => {
      await awaitCordisLifecycleSettled();
      return 'ok';
    });
    expect(result).toBe('ok');
  });

  it('队列任务内等待收敛会等待其派生的重入任务完成', async () => {
    let nestedDone = false;
    const result = await enqueueCordisLifecycle('outer-wait-nested', async () => {
      void enqueueCordisLifecycle('nested-child', async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
        nestedDone = true;
      });
      await awaitCordisLifecycleSettled();
      return nestedDone;
    });
    expect(result).toBe(true);
    expect(nestedDone).toBe(true);
  });

  it('重入任务自身等待收敛不等待自身 Promise', async () => {
    const result = await enqueueCordisLifecycle('outer', () =>
      enqueueCordisLifecycle('inner', async () => {
        await awaitCordisLifecycleSettled();
        return 'inner-ok';
      }),
    );
    expect(result).toBe('inner-ok');
  });
});
