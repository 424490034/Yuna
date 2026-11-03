// info 诊断引擎测试：拓扑分层 / 未知依赖 / 循环依赖 / 超时 / 取消 / 阻塞级联 / 输出顺序

import {
  CANCELED_MESSAGE,
  DoctorEngineError,
  runDoctorChecks,
  type EngineCheck,
} from '../engine';

// info 构造合成检查
function makeCheck(
  id: string,
  outcome: { status: string } & Record<string, unknown>,
  options: { requires?: string[]; timeoutMs?: number; lane?: string; run?: EngineCheck<string, never>['run'] } = {},
): EngineCheck<string, { status: string } & Record<string, unknown>> {
  return {
    id,
    requires: options.requires ?? [],
    timeoutMs: options.timeoutMs ?? 1000,
    lane: options.lane ?? 'default',
    run: options.run ?? (async () => outcome as never),
  };
}

describe('runDoctorChecks', () => {
  it('按前置依赖分层执行，输出顺序跟随入参声明', async () => {
    const order: string[] = [];
    const results = await runDoctorChecks({
      checks: [
        makeCheck('b', { status: 'pass' }, { requires: ['a'], run: async () => { order.push('b'); return { status: 'pass' } as never; } }),
        makeCheck('a', { status: 'pass' }, { run: async () => { order.push('a'); return { status: 'pass' } as never; } }),
      ],
    });
    expect(order).toEqual(['a', 'b']);
    expect(results.map((item) => item.id)).toEqual(['b', 'a']);
    expect(results.every((item) => item.status === 'pass')).toBe(true);
  });

  it('依赖未收录的检查时抛错', async () => {
    await expect(
      runDoctorChecks({ checks: [makeCheck('a', { status: 'pass' }, { requires: ['ghost'] })] }),
    ).rejects.toThrow(DoctorEngineError);
  });

  it('前置依赖成环时抛错', async () => {
    await expect(
      runDoctorChecks({
        checks: [
          makeCheck('a', { status: 'pass' }, { requires: ['b'] }),
          makeCheck('b', { status: 'pass' }, { requires: ['a'] }),
        ],
      }),
    ).rejects.toThrow(DoctorEngineError);
  });

  it('前置依赖失败时依赖项级联跳过并记录阻塞来源', async () => {
    const results = await runDoctorChecks({
      checks: [
        makeCheck('root', { status: 'fail' }),
        makeCheck('child', { status: 'pass' }, { requires: ['root'] }),
      ],
    });
    expect(results[1]).toMatchObject({ id: 'child', status: 'skip', skippedBy: 'root' });
  });

  it('前置仅 warn 不阻塞依赖项', async () => {
    const results = await runDoctorChecks({
      checks: [
        makeCheck('root', { status: 'warn' }),
        makeCheck('child', { status: 'pass' }, { requires: ['root'] }),
      ],
    });
    expect(results[1].status).toBe('pass');
  });

  it('探测超时按 error 落地并带时长', async () => {
    const results = await runDoctorChecks({
      checks: [
        makeCheck('slow', { status: 'pass' }, {
          timeoutMs: 50,
          run: (signal) => new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('ignored')));
          }),
        }),
      ],
    });
    expect(results[0].status).toBe('error');
    if (results[0].status === 'error') expect(results[0].message).toContain('超时');
  });

  it('整次取消：执行中的探测落地取消，依赖未启动的按阻塞来源级联跳过', async () => {
    const controller = new AbortController();
    const first = makeCheck('first', { status: 'pass' }, {
      run: (signal) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('ignored')));
      }),
    });
    const second = makeCheck('second', { status: 'pass' }, { requires: ['first'] });
    const pending = runDoctorChecks({ checks: [first, second], signal: controller.signal });
    controller.abort();
    const results = await pending;
    expect(results[0]).toMatchObject({ id: 'first', status: 'error', message: CANCELED_MESSAGE });
    // info 前置 error 属阻塞态，未启动的依赖项级联 skip（记录阻塞来源）
    expect(results[1]).toMatchObject({ id: 'second', status: 'skip', skippedBy: 'first' });
  });

  it('initialResults 恢复：已有结论的检查不再执行', async () => {
    const run = jest.fn(async () => ({ status: 'pass' }) as never);
    await runDoctorChecks({
      checks: [makeCheck('a', { status: 'pass' }, { run })],
      initialResults: [{ id: 'a', status: 'pass', durationMs: 1 } as never],
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('admit 返回 settled 时直接采纳外部结论', async () => {
    const results = await runDoctorChecks({
      checks: [makeCheck('a', { status: 'pass' })],
      admit: async () => ({ status: 'settled', outcome: { status: 'skip' } as never }),
    });
    expect(results[0]).toMatchObject({ id: 'a', status: 'skip', durationMs: 0 });
  });

  it('lane 并发上限生效', async () => {
    let concurrent = 0;
    let peak = 0;
    const results = await runDoctorChecks({
      laneLimits: { slow: 2 },
      checks: ['a', 'b', 'c', 'd'].map((id) =>
        makeCheck(id, { status: 'pass' }, {
          lane: 'slow',
          run: async () => {
            concurrent += 1;
            peak = Math.max(peak, concurrent);
            await new Promise((resolve) => setTimeout(resolve, 20));
            concurrent -= 1;
            return { status: 'pass' } as never;
          },
        }),
      ),
    });
    expect(results).toHaveLength(4);
    expect(peak).toBeLessThanOrEqual(2);
  });
});
