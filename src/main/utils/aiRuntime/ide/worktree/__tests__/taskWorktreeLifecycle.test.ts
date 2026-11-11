/**
 * 子任务隔离生命周期单测
 *
 * 覆盖：准备登记、按任务收尾、重复收尾幂等、退出排水幂等、
 * 失败收尾不阻塞排水、准备前清扫钩子。
 */

import type {
  GitWorktreeRunner,
  WorktreeFinalizeResult,
  WorktreePrepareResult,
} from '../gitWorktreeIsolation';
import { createTaskWorktreeLifecycle } from '../taskWorktreeLifecycle';

/** 构造准备结果 */
function prepareResult(input: { ok: boolean; dir?: string; reason?: string }): WorktreePrepareResult {
  return input;
}

/** 构造收尾结果 */
function finalizeResult(input: { ok: boolean; retained: boolean; message: string }): WorktreeFinalizeResult {
  return input;
}

/** 构造可观测的假运行器 */
function makeRunner(options?: {
  prepareImpl?: (taskId: string) => Promise<WorktreePrepareResult>;
  finalizeImpl?: (input: { dir: string; taskId: string; success: boolean }) => Promise<WorktreeFinalizeResult>;
}): GitWorktreeRunner & {
  prepareMock: jest.Mock<Promise<WorktreePrepareResult>, [string]>;
  finalizeMock: jest.Mock<
    Promise<WorktreeFinalizeResult>,
    [{ dir: string; taskId: string; success: boolean }]
  >;
} {
  const prepareMock = jest.fn(
    options?.prepareImpl ??
      (async (taskId: string) => prepareResult({ ok: true, dir: `/tmp/${taskId}` })),
  );
  const finalizeMock = jest.fn(
    options?.finalizeImpl ??
      (async (input: { dir: string; taskId: string; success: boolean }) =>
        finalizeResult({ ok: true, retained: false, message: `done:${String(input.success)}` })),
  );
  return {
    prepare: prepareMock,
    finalize: finalizeMock,
    prepareMock,
    finalizeMock,
  };
}

describe('createTaskWorktreeLifecycle', () => {
  it('准备成功后登记，按任务收尾移除登记', async () => {
    const runner = makeRunner();
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    const prepared = await lifecycle.prepare({ taskId: 'ta-1', mainRoot: '/repo' });
    expect(prepared).toEqual({ ok: true, dir: '/tmp/ta-1' });
    expect(lifecycle.has('ta-1')).toBe(true);
    expect(lifecycle.activeDirs()).toEqual(['/tmp/ta-1']);

    await lifecycle.finalize('ta-1', true);
    expect(lifecycle.has('ta-1')).toBe(false);
    expect(runner.finalizeMock).toHaveBeenCalledTimes(1);
    expect(runner.finalizeMock).toHaveBeenCalledWith({
      dir: '/tmp/ta-1',
      taskId: 'ta-1',
      success: true,
    });
  });

  it('准备失败不登记', async () => {
    const runner = makeRunner({
      prepareImpl: async () => prepareResult({ ok: false, reason: 'not-git-repo' }),
    });
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    const prepared = await lifecycle.prepare({ taskId: 'ta-2', mainRoot: '/repo' });
    expect(prepared).toEqual({ ok: false, reason: 'not-git-repo' });
    expect(lifecycle.has('ta-2')).toBe(false);
  });

  it('重复收尾只执行一次（幂等）', async () => {
    const runner = makeRunner();
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    await lifecycle.prepare({ taskId: 'ta-3', mainRoot: '/repo' });
    await Promise.all([
      lifecycle.finalize('ta-3', false),
      lifecycle.finalize('ta-3', false),
    ]);
    await lifecycle.finalize('ta-3', false);
    expect(runner.finalizeMock).toHaveBeenCalledTimes(1);
  });

  it('退出排水：收尾全部活跃工作树并按失败语义清理', async () => {
    const runner = makeRunner();
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    await lifecycle.prepare({ taskId: 'ta-4', mainRoot: '/repo' });
    await lifecycle.prepare({ taskId: 'ta-5', mainRoot: '/repo' });
    await lifecycle.drain();

    expect(lifecycle.size()).toBe(0);
    expect(runner.finalizeMock).toHaveBeenCalledTimes(2);
    for (const call of runner.finalizeMock.mock.calls) {
      expect(call[0].success).toBe(false);
    }
  });

  it('退出排水重复调用幂等（第二次无副作用）', async () => {
    const runner = makeRunner();
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    await lifecycle.prepare({ taskId: 'ta-6', mainRoot: '/repo' });
    await lifecycle.drain();
    await lifecycle.drain();

    expect(runner.finalizeMock).toHaveBeenCalledTimes(1);
    expect(lifecycle.size()).toBe(0);
  });

  it('收尾异常不向上抛出且不阻塞排水', async () => {
    const runner = makeRunner({
      finalizeImpl: async () => {
        throw new Error('收尾失败');
      },
    });
    const lifecycle = createTaskWorktreeLifecycle({ createRunner: () => runner });

    await lifecycle.prepare({ taskId: 'ta-7', mainRoot: '/repo' });
    await expect(lifecycle.drain()).resolves.toBeUndefined();
    expect(lifecycle.size()).toBe(0);
  });

  it('准备前清扫钩子失败不阻断准备', async () => {
    const runner = makeRunner();
    const lifecycle = createTaskWorktreeLifecycle({
      createRunner: () => runner,
      beforePrepare: async () => {
        throw new Error('清扫失败');
      },
    });

    const prepared = await lifecycle.prepare({ taskId: 'ta-8', mainRoot: '/repo' });
    expect(prepared.ok).toBe(true);
    expect(lifecycle.has('ta-8')).toBe(true);
  });
});
