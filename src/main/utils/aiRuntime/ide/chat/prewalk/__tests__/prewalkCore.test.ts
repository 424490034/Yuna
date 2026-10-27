/**
 * prewalk 管线核心测试
 *
 * 覆盖：配置解析 / 逐步骤执行（成功/告警/失败跳过/超时）/ 单任务互斥排队 / 落库回读
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { enqueueThreadPrewalk } from '../prewalkQueue';
import {
  parseTurnPrewalkConfig,
  runPrewalkSteps,
  runTurnPrewalk,
} from '../prewalkCore';
import { PREWALK_CHECKPOINT_DIR_ENV, readThreadPrewalkCheckpoint } from '../prewalkCheckpointStore';
import type { PrewalkStepContext, PrewalkStepDefinition } from '../prewalkTypes';

/** 构造步骤上下文（最小形态） */
function buildContext(threadId = 't-core'): PrewalkStepContext {
  return {
    threadId,
    modelId: 'model-a',
    vendorId: 'vendor-a',
    entries: [],
    sendMessages: [],
    systemText: 'sys',
    contextWindowTokens: 100000,
    maxOutputTokens: 8192,
  };
}

/** 构造恒定 ok 的步骤 */
function okStep(id: string): PrewalkStepDefinition {
  return {
    id,
    name: `步骤-${id}`,
    run: async () => ({ status: 'ok', issues: [] }),
  };
}

describe('parseTurnPrewalkConfig', () => {
  it('缺省配置：关闭 + 全部内置步骤 + 默认超时', () => {
    const config = parseTurnPrewalkConfig(undefined);
    expect(config.enabled).toBe(false);
    expect(config.steps).toEqual(['ledger-consistency', 'context-budget']);
    expect(config.stepTimeoutMs).toBe(5000);
  });

  it('开启开关生效', () => {
    expect(parseTurnPrewalkConfig({ enabled: true }).enabled).toBe(true);
  });

  it('步骤清单过滤未知 id；全部未知回退默认集', () => {
    const filtered = parseTurnPrewalkConfig({ enabled: true, steps: ['ledger-consistency', 'bogus'] });
    expect(filtered.steps).toEqual(['ledger-consistency']);
    const fallback = parseTurnPrewalkConfig({ enabled: true, steps: ['bogus'] });
    expect(fallback.steps).toEqual(['ledger-consistency', 'context-budget']);
  });

  it('非法超时回退默认值', () => {
    expect(parseTurnPrewalkConfig({ stepTimeoutMs: -1 }).stepTimeoutMs).toBe(5000);
    expect(parseTurnPrewalkConfig({ stepTimeoutMs: 250 }).stepTimeoutMs).toBe(250);
  });
});

describe('runPrewalkSteps', () => {
  it('逐步骤产出检查点（ok 形态）', async () => {
    const checkpoint = await runPrewalkSteps({
      config: { enabled: true, steps: ['a', 'b'], stepTimeoutMs: 1000 },
      context: buildContext(),
      steps: [okStep('a'), okStep('b')],
    });
    expect(checkpoint.threadId).toBe('t-core');
    expect(checkpoint.modelId).toBe('model-a');
    expect(checkpoint.steps.map((step) => step.status)).toEqual(['ok', 'ok']);
    expect(checkpoint.finishedAt).toBeGreaterThanOrEqual(checkpoint.startedAt);
  });

  it('步骤抛错记 failed 并继续后续步骤（失败不阻断）', async () => {
    const failing: PrewalkStepDefinition = {
      id: 'boom',
      name: '抛错步骤',
      run: async () => {
        throw new Error('核验异常');
      },
    };
    const checkpoint = await runPrewalkSteps({
      config: { enabled: true, steps: ['boom', 'after'], stepTimeoutMs: 1000 },
      context: buildContext(),
      steps: [failing, okStep('after')],
    });
    expect(checkpoint.steps[0]?.status).toBe('failed');
    expect(checkpoint.steps[0]?.error).toContain('核验异常');
    expect(checkpoint.steps[1]?.status).toBe('ok');
  });

  it('步骤超时记 failed 且管线正常收尾', async () => {
    const hanging: PrewalkStepDefinition = {
      id: 'hang',
      name: '挂起步骤',
      run: () => new Promise(() => undefined),
    };
    const checkpoint = await runPrewalkSteps({
      config: { enabled: true, steps: ['hang'], stepTimeoutMs: 30 },
      context: buildContext(),
      steps: [hanging],
    });
    expect(checkpoint.steps[0]?.status).toBe('failed');
    expect(checkpoint.steps[0]?.error).toContain('超时');
  });

  it('warn 产出携带问题清单', async () => {
    const warning: PrewalkStepDefinition = {
      id: 'warn-step',
      name: '告警步骤',
      run: async () => ({
        status: 'warn',
        issues: [{ code: 'over-budget', message: '超限' }],
      }),
    };
    const checkpoint = await runPrewalkSteps({
      config: { enabled: true, steps: ['warn-step'], stepTimeoutMs: 1000 },
      context: buildContext(),
      steps: [warning],
    });
    expect(checkpoint.steps[0]?.status).toBe('warn');
    expect(checkpoint.steps[0]?.issues[0]?.code).toBe('over-budget');
  });
});

describe('runTurnPrewalk', () => {
  let dir: string;
  const originalEnv = process.env[PREWALK_CHECKPOINT_DIR_ENV];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'prewalk-core-'));
    process.env[PREWALK_CHECKPOINT_DIR_ENV] = dir;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env[PREWALK_CHECKPOINT_DIR_ENV];
    } else {
      process.env[PREWALK_CHECKPOINT_DIR_ENV] = originalEnv;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('关闭态直接返回（不执行步骤、不落库）', async () => {
    let executed = 0;
    await runTurnPrewalk({
      config: { enabled: false, steps: ['a'], stepTimeoutMs: 1000 },
      context: buildContext('t-off'),
      steps: [
        {
          id: 'a',
          name: '计数步骤',
          run: async () => {
            executed += 1;
            return { status: 'ok', issues: [] };
          },
        },
      ],
    });
    expect(executed).toBe(0);
    expect(await readThreadPrewalkCheckpoint('t-off')).toBeNull();
  });

  it('开启态执行步骤并落库可回读', async () => {
    await runTurnPrewalk({
      config: { enabled: true, steps: ['a'], stepTimeoutMs: 1000 },
      context: buildContext('t-on'),
      steps: [okStep('a')],
    });
    const stored = await readThreadPrewalkCheckpoint('t-on');
    expect(stored?.threadId).toBe('t-on');
    expect(stored?.steps.map((step) => step.id)).toEqual(['a']);
  });
});

describe('enqueueThreadPrewalk 单任务互斥', () => {
  it('同线程任务串行执行（排队语义）', async () => {
    const events: string[] = [];
    let releaseA: (() => void) | undefined;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const taskA = async (): Promise<void> => {
      events.push('a-start');
      await gateA;
      events.push('a-end');
    };
    const taskB = async (): Promise<void> => {
      events.push('b-start');
      events.push('b-end');
    };
    const promiseA = enqueueThreadPrewalk('t-mutex', taskA);
    const promiseB = enqueueThreadPrewalk('t-mutex', taskB);
    await Promise.resolve();
    expect(events).toEqual(['a-start']);
    releaseA?.();
    await promiseA;
    await promiseB;
    expect(events).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
  });

  it('前序任务失败不阻断后续排队任务', async () => {
    const events: string[] = [];
    const taskA = async (): Promise<void> => {
      events.push('a-start');
      throw new Error('前序失败');
    };
    const taskB = async (): Promise<void> => {
      events.push('b-start');
    };
    await enqueueThreadPrewalk('t-fail', taskA).catch(() => undefined);
    await enqueueThreadPrewalk('t-fail', taskB);
    expect(events).toEqual(['a-start', 'b-start']);
  });

  it('不同线程任务互不阻塞', async () => {
    const events: string[] = [];
    let releaseA: (() => void) | undefined;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const promiseA = enqueueThreadPrewalk('t-x', async () => {
      events.push('x-start');
      await gateA;
    });
    const promiseB = enqueueThreadPrewalk('t-y', async () => {
      events.push('y-start');
    });
    await Promise.resolve();
    expect(events).toEqual(['x-start', 'y-start']);
    releaseA?.();
    await promiseA;
    await promiseB;
  });
});
