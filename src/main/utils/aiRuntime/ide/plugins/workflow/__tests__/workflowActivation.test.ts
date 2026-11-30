/**
 * @jest-environment node
 */
/**
 * workflowActivation 单元测试：首轮注入一次性、状态行字节稳定、阶段回落、单激活冲突。
 */
import {
  buildWorkflowTurnInjection,
  detectWorkflowConflict,
  renderWorkflowPromptBlock,
  resolveWorkflowPhase,
} from '../workflowActivation';
import type { WorkflowContribution } from '../workflowContributionCore';

/** 造一个带状态注入的工作流 */
function makeWorkflow(overrides: Partial<WorkflowContribution> = {}): WorkflowContribution {
  return {
    id: 'idea',
    name: 'Idea',
    description: null,
    trigger: 'idea',
    phases: ['open', 'design', 'build'],
    statusInjection: {
      template: 'workflow={id} phase={phase} change={change}',
      recoverHint: null,
    },
    activationPrompt: '首轮注入正文',
    skillsDir: null,
    hooksFile: null,
    setup: null,
    pluginId: 'p1',
    installDir: '/p1',
    ...overrides,
  };
}

describe('resolveWorkflowPhase', () => {
  it('合法阶段直接采用', () => {
    expect(resolveWorkflowPhase(makeWorkflow(), 'build')).toBe('build');
  });

  it('非法或缺失阶段回落 phases 首项', () => {
    expect(resolveWorkflowPhase(makeWorkflow(), 'unknown')).toBe('open');
    expect(resolveWorkflowPhase(makeWorkflow(), undefined)).toBe('open');
    expect(resolveWorkflowPhase(makeWorkflow(), '  ')).toBe('open');
  });

  it('phases 为空时返回 null', () => {
    expect(resolveWorkflowPhase(makeWorkflow({ phases: [] }), 'x')).toBeNull();
  });
});

describe('buildWorkflowTurnInjection', () => {
  it('首轮注入提示词并标记已激活', () => {
    const injection = buildWorkflowTurnInjection(makeWorkflow(), {
      workflowId: 'idea',
      phase: 'design',
      change: 'feat-x',
      activatedBefore: false,
    });
    expect(injection.activationPrompt).toBe('首轮注入正文');
    expect(injection.statusLine).toBe('workflow=idea phase=design change=feat-x');
    expect(injection.markActivated).toBe(true);
  });

  it('非首轮不再注入提示词，仅保留状态行', () => {
    const injection = buildWorkflowTurnInjection(makeWorkflow(), {
      workflowId: 'idea',
      phase: 'build',
      activatedBefore: true,
    });
    expect(injection.activationPrompt).toBeNull();
    expect(injection.statusLine).toBe('workflow=idea phase=build change=');
    expect(injection.markActivated).toBe(false);
  });

  it('无 statusInjection 时不产出状态行', () => {
    const injection = buildWorkflowTurnInjection(makeWorkflow({ statusInjection: null }), {
      workflowId: 'idea',
      activatedBefore: true,
    });
    expect(injection.statusLine).toBeNull();
  });

  it('无 activationPrompt 时首轮也不注入长文但仍标记', () => {
    const injection = buildWorkflowTurnInjection(makeWorkflow({ activationPrompt: null }), {
      workflowId: 'idea',
      activatedBefore: false,
    });
    expect(injection.activationPrompt).toBeNull();
    expect(injection.markActivated).toBe(true);
  });

  it('同输入多次调用产出完全相同的状态行（字节稳定）', () => {
    const state = { workflowId: 'idea', phase: 'design', change: 'c1', activatedBefore: true } as const;
    const a = buildWorkflowTurnInjection(makeWorkflow(), state).statusLine;
    const b = buildWorkflowTurnInjection(makeWorkflow(), state).statusLine;
    expect(a).toBe(b);
  });
});

describe('renderWorkflowPromptBlock', () => {
  it('首轮拼接提示词与状态行', () => {
    const text = renderWorkflowPromptBlock(
      buildWorkflowTurnInjection(makeWorkflow(), { workflowId: 'idea', phase: 'open', activatedBefore: false }),
    );
    expect(text).toContain('首轮注入正文');
    expect(text).toContain('当前工作流状态：workflow=idea phase=open');
  });

  it('仅状态行时只输出状态行', () => {
    const text = renderWorkflowPromptBlock(
      buildWorkflowTurnInjection(makeWorkflow(), { workflowId: 'idea', activatedBefore: true }),
    );
    expect(text).toBe('当前工作流状态：workflow=idea phase=open change=');
  });

  it('两者皆空时返回 null（零注入）', () => {
    const text = renderWorkflowPromptBlock({
      activationPrompt: null,
      statusLine: null,
      markActivated: false,
    });
    expect(text).toBeNull();
  });
});

describe('detectWorkflowConflict', () => {
  it('无当前激活或同一工作流时无冲突', () => {
    expect(detectWorkflowConflict(null, 'idea')).toBeNull();
    expect(detectWorkflowConflict('idea', 'idea')).toBeNull();
  });

  it('切换到另一工作流时返回旧 id', () => {
    expect(detectWorkflowConflict('idea', 'other')).toBe('idea');
  });
});
