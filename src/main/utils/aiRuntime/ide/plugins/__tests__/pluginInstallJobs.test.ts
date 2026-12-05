/**
 * @jest-environment node
 */
// info 安装任务用例：阶段进度、成功/失败/取消状态、旧版本保留提示
import {
  answerPluginBuildApproval,
  cancelPluginInstallJob,
  configurePluginInstallJobProviders,
  getPluginInstallJob,
  listPluginInstallJobs,
  resetPluginInstallJobsForTest,
  startPluginInstallJob,
  type PluginInstallJobParams,
  type PluginInstallJobPhase,
  type PluginInstallJobRunnerContext,
} from '../pluginInstallJobs';
import { resetPluginBuildApprovalsForTest } from '../pluginBuildApprovalGate';

// info 当前活动任务 id（阶段断言用）
let activeJobId = '';

/** 构造安装入参 */
function makeParams(overrides: Partial<PluginInstallJobParams> = {}): PluginInstallJobParams {
  return {
    marketplaceName: 'demo-market',
    pluginName: 'demo',
    scope: 'user',
    ...overrides,
  };
}

/** 等待任务落到终态 */
async function settleJob(jobId: string): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    const job = getPluginInstallJob(jobId);
    if (job && job.status !== 'running') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`job did not settle: ${jobId}`);
}

/** 等待任务进入指定阶段 */
async function waitForPhase(jobId: string, phase: PluginInstallJobPhase): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    if (getPluginInstallJob(jobId)?.phase === phase) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`job did not reach phase ${phase}: ${jobId}`);
}

beforeEach(() => {
  resetPluginInstallJobsForTest();
  resetPluginBuildApprovalsForTest();
});

describe('pluginInstallJobs', () => {
  test('运行期上报阶段并最终成功', async () => {
    const seen: string[] = [];
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async (_params: PluginInstallJobParams, ctx: PluginInstallJobRunnerContext) => {
        ctx.onPhase('resolving');
        seen.push(getPluginInstallJob(activeJobId)?.phase ?? '');
        ctx.onPhase('materializing');
        ctx.onPhase('writing');
        ctx.onPhase('activating');
      },
    });
    const job = startPluginInstallJob(makeParams());
    activeJobId = job.id;
    await settleJob(job.id);
    const final = getPluginInstallJob(job.id);
    expect(final).toMatchObject({ status: 'succeeded', phase: 'done' });
    expect(final?.rollback).toBeUndefined();
    expect(seen).toEqual(['resolving']);
    expect(listPluginInstallJobs()).toHaveLength(1);
  });

  test('失败时记录原因并在旧版本存在时提示已保留', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(true),
      runner: async () => {
        throw new Error('plugin-integrity-failed');
      },
    });
    const job = startPluginInstallJob(makeParams());
    await settleJob(job.id);
    expect(getPluginInstallJob(job.id)).toMatchObject({
      status: 'failed',
      error: 'plugin-integrity-failed',
      rollback: 'old-version-kept',
      finishedAt: expect.any(Number),
    });
  });

  test('已知失败返回可读原因并保留旧版本', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(true),
      runner: async () => {
        throw new Error('plugin-integrity-failed');
      },
    });
    const job = startPluginInstallJob(makeParams());
    await settleJob(job.id);
    expect(getPluginInstallJob(job.id)).toMatchObject({
      status: 'failed',
      error: 'plugin-integrity-failed',
      errorReason: '插件完整性校验失败，旧版本已保留',
      rollback: 'old-version-kept',
    });
  });

  test('首次安装失败不产生回滚提示', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async () => {
        throw new Error('network-down');
      },
    });
    const job = startPluginInstallJob(makeParams());
    await settleJob(job.id);
    const failed = getPluginInstallJob(job.id);
    expect(failed).toMatchObject({ status: 'failed' });
    expect(failed?.rollback).toBeUndefined();
  });

  test('取消运行中的任务标记 cancelled 并清理阶段', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(true),
      runner: async (_params: PluginInstallJobParams, ctx: PluginInstallJobRunnerContext) => {
        ctx.onPhase('materializing');
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (ctx.signal.aborted) {
          throw new Error('install-cancelled');
        }
      },
    });
    const job = startPluginInstallJob(makeParams());
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(cancelPluginInstallJob(job.id)).toBe(true);
    await settleJob(job.id);
    expect(getPluginInstallJob(job.id)).toMatchObject({
      status: 'cancelled',
      rollback: 'old-version-kept',
    });
  });

  test('取消已结束的任务返回 false', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async () => undefined,
    });
    const job = startPluginInstallJob(makeParams());
    await settleJob(job.id);
    expect(cancelPluginInstallJob(job.id)).toBe(false);
  });

  test('同键运行中任务复用同一 jobId', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      },
    });
    const first = startPluginInstallJob(makeParams());
    const second = startPluginInstallJob(makeParams());
    expect(second.id).toBe(first.id);
    await settleJob(first.id);
  });

  test('相同键在终态后可重新安装', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async () => undefined,
    });
    const first = startPluginInstallJob(makeParams());
    await settleJob(first.id);
    const second = startPluginInstallJob(makeParams());
    expect(second.id).not.toBe(first.id);
    await settleJob(second.id);
  });

  test('请求构建放行时进入确认阶段，携带待执行脚本', async () => {
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async (_params: PluginInstallJobParams, ctx: PluginInstallJobRunnerContext) => {
        const answer = await ctx.requestBuildApproval({
          pluginName: 'demo',
          scripts: [{ name: 'postinstall', command: 'node setup.js' }],
        });
        expect(answer.decision).toBe('allow');
      },
    });
    const job = startPluginInstallJob(makeParams());
    await waitForPhase(job.id, 'awaiting-build-approval');
    const waiting = getPluginInstallJob(job.id);
    expect(waiting?.buildApproval).toEqual({
      pluginName: 'demo',
      scripts: [{ name: 'postinstall', command: 'node setup.js' }],
    });
    expect(answerPluginBuildApproval(job.id, 'allow', true)).toBe(true);
    await settleJob(job.id);
    const final = getPluginInstallJob(job.id);
    expect(final?.status).toBe('succeeded');
    expect(final?.buildApproval).toBeUndefined();
  });

  test('取消待确认任务按拒绝唤醒并落到 cancelled', async () => {
    let seenDecision = '';
    configurePluginInstallJobProviders({
      hasPreviousInstall: jest.fn().mockResolvedValue(false),
      runner: async (_params: PluginInstallJobParams, ctx: PluginInstallJobRunnerContext) => {
        const answer = await ctx.requestBuildApproval({ pluginName: 'demo', scripts: [] });
        seenDecision = answer.decision;
        if (ctx.signal.aborted) {
          throw new Error('install-cancelled');
        }
      },
    });
    const job = startPluginInstallJob(makeParams());
    await waitForPhase(job.id, 'awaiting-build-approval');
    expect(cancelPluginInstallJob(job.id)).toBe(true);
    await settleJob(job.id);
    expect(seenDecision).toBe('deny');
    expect(getPluginInstallJob(job.id)?.status).toBe('cancelled');
  });

  test('非等待中的任务回应放行返回 false', () => {
    expect(answerPluginBuildApproval('missing-job', 'allow', false)).toBe(false);
  });
});
