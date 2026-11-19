/**
 * Research 策略核心测试：默认关闭、显式启用、命令/工具白名单、来源网络门禁与预算上限。
 */

import {
  DEFAULT_MAX_DURATION_MS,
  DEFAULT_MAX_ITERATIONS,
  HARD_MAX_DURATION_MS,
  HARD_MAX_ITERATIONS,
  MIN_MAX_DURATION_MS,
  checkResearchCommand,
  checkResearchSource,
  checkResearchTool,
  evaluateResearchBudget,
  resolveResearchPolicy,
} from '../researchPolicyCore';

describe('researchPolicyCore 默认关闭', () => {
  it('缺省策略关闭、仅本地并保留默认预算', () => {
    const policy = resolveResearchPolicy();

    expect(policy.enabled).toBe(false);
    expect(policy.localOnly).toBe(true);
    expect(policy.maxIterations).toBe(DEFAULT_MAX_ITERATIONS);
    expect(policy.maxDurationMs).toBe(DEFAULT_MAX_DURATION_MS);
  });

  it('未显式启用时命令、工具、来源与预算均被拒绝', () => {
    const policy = resolveResearchPolicy();

    expect(checkResearchCommand('git status', policy)).toEqual({ allowed: false, reason: 'disabled' });
    expect(checkResearchTool('read', policy).reason).toBe('disabled');
    expect(checkResearchSource('workspace:src', policy).reason).toBe('disabled');
    expect(evaluateResearchBudget({ policy, iteration: 0, elapsedMs: 0 })).toBe('disabled');
  });
});

describe('researchPolicyCore 显式启用与白名单', () => {
  /** 测试用开启策略 */
  const policy = resolveResearchPolicy({
    enabled: true,
    allowedCommands: ['git'],
    allowedTools: ['read'],
    allowedSources: ['workspace'],
  });

  it('白名单内的命令与工具放行', () => {
    expect(checkResearchCommand('git status', policy)).toEqual({ allowed: true, reason: null });
    expect(checkResearchCommand('GIT.exe log', policy)).toEqual({ allowed: true, reason: null });
    expect(checkResearchTool('read', policy)).toEqual({ allowed: true, reason: null });
  });

  it('白名单外的命令与工具拒绝', () => {
    expect(checkResearchCommand('rm -rf dist', policy).reason).toBe('command-denied');
    expect(checkResearchCommand('   ', policy).reason).toBe('command-denied');
    expect(checkResearchTool('write', policy).reason).toBe('tool-denied');
  });

  it('网络来源始终拒绝，协议相对地址同样拒绝', () => {
    expect(checkResearchSource('https://example.com/a', policy).reason).toBe('network-denied');
    expect(checkResearchSource('ws://example.com/socket', policy).reason).toBe('network-denied');
    expect(checkResearchSource('//example.com/a', policy).reason).toBe('network-denied');
  });

  it('本地路径来源直接放行，具名来源需显式白名单', () => {
    expect(checkResearchSource('src/index.ts', policy).allowed).toBe(true);
    expect(checkResearchSource('./docs/plan.md', policy).allowed).toBe(true);
    expect(checkResearchSource('C:\\work\\repo\\a.ts', policy).allowed).toBe(true);
    expect(checkResearchSource('workspace', policy).allowed).toBe(true);
    expect(checkResearchSource('external-index', policy).reason).toBe('source-denied');
  });
});

describe('researchPolicyCore 预算与硬边界', () => {
  it('迭代或时长达到上限返回对应停止原因', () => {
    const policy = resolveResearchPolicy({ enabled: true, maxIterations: 2, maxDurationMs: 1_000 });

    expect(evaluateResearchBudget({ policy, iteration: 1, elapsedMs: 500 })).toBeNull();
    expect(evaluateResearchBudget({ policy, iteration: 2, elapsedMs: 0 })).toBe('iteration-limit');
    expect(evaluateResearchBudget({ policy, iteration: 0, elapsedMs: 1_000 })).toBe('duration-limit');
    expect(evaluateResearchBudget({ policy, iteration: 9, elapsedMs: 9_000 })).toBe('iteration-limit');
  });

  it('覆盖值被收敛到硬边界', () => {
    const tooLarge = resolveResearchPolicy({ enabled: true, maxIterations: 1_000_000, maxDurationMs: 10_000_000 });
    const tooSmall = resolveResearchPolicy({ enabled: true, maxIterations: 0, maxDurationMs: 0 });

    expect(tooLarge.maxIterations).toBe(HARD_MAX_ITERATIONS);
    expect(tooLarge.maxDurationMs).toBe(HARD_MAX_DURATION_MS);
    expect(tooSmall.maxIterations).toBe(1);
    expect(tooSmall.maxDurationMs).toBe(MIN_MAX_DURATION_MS);
  });
});
