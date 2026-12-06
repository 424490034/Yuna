/**
 * @jest-environment node
 */
/**
 * workflowSetupCore 单元测试：probe 幂等跳过、失败停止、required 阻断语义。
 */
import { collectCompletedStepIds, runWorkflowSetup } from '../workflowSetupCore';
import type { WorkflowSetupSpec } from '../workflowContributionCore';

/** 造 setup 声明 */
function makeSetup(overrides: Partial<WorkflowSetupSpec> = {}): WorkflowSetupSpec {
  return {
    required: false,
    steps: [
      { id: 'probe', mode: 'probe', command: 'codegraph --version', timeoutMs: 5000 },
      { id: 'cli', mode: 'command', command: 'npm install -g codegraph', timeoutMs: 180000 },
      { id: 'init', mode: 'command', command: 'codegraph init -i', timeoutMs: 300000 },
    ],
    ...overrides,
  };
}

/** 记录调用顺序的执行器 */
function makeExecutors(results: Record<string, { ok: boolean; output?: string; error?: string }>) {
  const calls: string[] = [];
  return {
    calls,
    executors: {
      runCommand: async ({ command }: { command: string; timeoutMs: number }) => {
        calls.push(command);
        return results[command] ?? { ok: true, output: `ok:${command}` };
      },
    },
  };
}

describe('runWorkflowSetup', () => {
  it('无 setup 声明视为成功且无步骤', async () => {
    const { executors } = makeExecutors({});
    const result = await runWorkflowSetup({ setup: null, executors });
    expect(result).toEqual({
      ok: true,
      probeHit: false,
      failedStepId: null,
      steps: [],
      blocksActivation: false,
    });
  });

  it('probe 命中时跳过后续安装步骤', async () => {
    const { calls, executors } = makeExecutors({ 'codegraph --version': { ok: true } });
    const result = await runWorkflowSetup({ setup: makeSetup(), executors });
    expect(result.ok).toBe(true);
    expect(result.probeHit).toBe(true);
    expect(calls).toEqual(['codegraph --version']);
    expect(result.steps.map((step) => [step.id, step.skipped])).toEqual([
      ['probe', false],
      ['cli', true],
      ['init', true],
    ]);
  });

  it('probe 未命中时继续执行安装步骤', async () => {
    const { calls, executors } = makeExecutors({
      'codegraph --version': { ok: false, error: 'not found' },
      'npm install -g codegraph': { ok: true },
      'codegraph init -i': { ok: true },
    });
    const result = await runWorkflowSetup({ setup: makeSetup(), executors });
    expect(result.ok).toBe(true);
    expect(result.probeHit).toBe(false);
    expect(calls).toEqual([
      'codegraph --version',
      'npm install -g codegraph',
      'codegraph init -i',
    ]);
  });

  it('中途失败即停止后续步骤', async () => {
    const { calls, executors } = makeExecutors({
      'codegraph --version': { ok: false },
      'npm install -g codegraph': { ok: false, error: 'install failed' },
    });
    const result = await runWorkflowSetup({ setup: makeSetup(), executors });
    expect(result.ok).toBe(false);
    expect(result.failedStepId).toBe('cli');
    expect(result.error).toBe('install failed');
    expect(calls).toEqual(['codegraph --version', 'npm install -g codegraph']);
    // info required:false → 不阻断激活（降级）
    expect(result.blocksActivation).toBe(false);
  });

  it('required:true 时安装步骤失败阻断激活', async () => {
    const { executors } = makeExecutors({
      'codegraph --version': { ok: false },
      'npm install -g codegraph': { ok: false, error: 'x' },
    });
    const result = await runWorkflowSetup({ setup: makeSetup({ required: true }), executors });
    expect(result.ok).toBe(false);
    expect(result.blocksActivation).toBe(true);
  });

  it('已完成步骤被跳过（幂等重入）', async () => {
    const { calls, executors } = makeExecutors({});
    const result = await runWorkflowSetup({
      setup: makeSetup(),
      executors,
      completedStepIds: ['probe', 'cli'],
    });
    expect(calls).toEqual(['codegraph init -i']);
    expect(result.steps.slice(0, 2).every((step) => step.skipped)).toBe(true);
    expect(result.ok).toBe(true);
  });

  it('执行器抛错按失败处理且不外泄堆栈', async () => {
    const result = await runWorkflowSetup({
      setup: { required: true, steps: [{ id: 'a', mode: 'command', command: 'boom', timeoutMs: 1000 }] },
      executors: {
        runCommand: async () => {
          throw new Error('内部路径 /secret/path');
        },
      },
    });
    expect(result.ok).toBe(false);
    expect(result.blocksActivation).toBe(true);
    expect(JSON.stringify(result)).not.toContain('/secret/path');
  });

  it('长输出截断保留尾部', async () => {
    const long = `${'a'.repeat(600)}TAIL`;
    const { executors } = makeExecutors({
      'codegraph --version': { ok: true, output: long },
    });
    const result = await runWorkflowSetup({ setup: makeSetup(), executors });
    const probe = result.steps[0];
    expect(probe.output?.length).toBeLessThanOrEqual(401);
    expect(probe.output?.endsWith('TAIL')).toBe(true);
  });
});

describe('collectCompletedStepIds', () => {
  it('只收集成功步骤', async () => {
    const { executors } = makeExecutors({
      'codegraph --version': { ok: false },
      'npm install -g codegraph': { ok: true },
      'codegraph init -i': { ok: false, error: 'x' },
    });
    const result = await runWorkflowSetup({ setup: makeSetup(), executors });
    expect(collectCompletedStepIds(result)).toEqual(['cli']);
  });
});
