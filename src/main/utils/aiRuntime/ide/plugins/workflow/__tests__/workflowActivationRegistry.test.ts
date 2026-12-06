/**
 * @jest-environment node
 */
/**
 * workflowActivationRegistry 单元测试：单激活、首轮一次性消费、阶段更新与退出。
 */
import {
  activateWorkflow,
  deactivateWorkflow,
  readActivatedWorkflow,
  readWorkflowPromptBlock,
  resetWorkflowActivations,
  updateWorkflowState,
} from '../workflowActivationRegistry';
import type { WorkflowContribution } from '../workflowContributionCore';

/** 造工作流声明 */
function makeWorkflow(id: string, activationPrompt: string | null = '首轮正文'): WorkflowContribution {
  return {
    id,
    name: id,
    description: null,
    trigger: id,
    phases: ['open', 'build'],
    statusInjection: { template: 'workflow={id} phase={phase}', recoverHint: null },
    activationPrompt,
    skillsDir: null,
    hooksFile: null,
    setup: null,
    pluginId: `plugin-${id}`,
    installDir: `/plugins/${id}`,
  };
}

afterEach(() => {
  resetWorkflowActivations();
});

describe('activateWorkflow', () => {
  it('激活后可读回声明', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') });
    expect(readActivatedWorkflow('t1')?.id).toBe('idea');
    expect(readActivatedWorkflow('t2')).toBeNull();
  });

  it('空会话 id 不激活', () => {
    expect(activateWorkflow({ threadId: '  ', workflow: makeWorkflow('idea') })).toEqual({ replaced: null });
    expect(readActivatedWorkflow('  ')).toBeNull();
  });

  it('切换工作流时返回被替换的旧 id（单激活）', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') });
    const result = activateWorkflow({ threadId: 't1', workflow: makeWorkflow('other') });
    expect(result.replaced).toBe('idea');
    expect(readActivatedWorkflow('t1')?.id).toBe('other');
  });

  it('重复激活同一工作流不产生替换', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') });
    expect(activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') }).replaced).toBeNull();
  });
});

describe('readWorkflowPromptBlock', () => {
  it('首轮返回提示词 + 状态行，次轮只返回状态行', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea'), phase: 'build' });
    const first = readWorkflowPromptBlock('t1');
    expect(first?.name).toBe('workflow');
    expect(first?.text).toContain('首轮正文');
    expect(first?.text).toContain('workflow=idea phase=build');

    const second = readWorkflowPromptBlock('t1');
    expect(second?.text).not.toContain('首轮正文');
    expect(second?.text).toBe('当前工作流状态：workflow=idea phase=build');
  });

  it('次轮之后状态行保持字节稳定', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') });
    readWorkflowPromptBlock('t1');
    const a = readWorkflowPromptBlock('t1')?.text;
    const b = readWorkflowPromptBlock('t1')?.text;
    expect(a).toBe(b);
  });

  it('未激活会话返回 null（零注入）', () => {
    expect(readWorkflowPromptBlock('nope')).toBeNull();
  });

  it('无提示词无状态行时返回 null', () => {
    activateWorkflow({
      threadId: 't1',
      workflow: { ...makeWorkflow('idea', null), statusInjection: null },
    });
    expect(readWorkflowPromptBlock('t1')).toBeNull();
  });
});

describe('updateWorkflowState / deactivateWorkflow', () => {
  it('更新阶段后状态行随之变化', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea'), phase: 'open' });
    readWorkflowPromptBlock('t1');
    expect(updateWorkflowState({ threadId: 't1', phase: 'build' })).toBe(true);
    expect(readWorkflowPromptBlock('t1')?.text).toContain('phase=build');
  });

  it('未激活会话更新返回 false', () => {
    expect(updateWorkflowState({ threadId: 'nope', phase: 'build' })).toBe(false);
  });

  it('退出后不再注入', () => {
    activateWorkflow({ threadId: 't1', workflow: makeWorkflow('idea') });
    expect(deactivateWorkflow('t1')).toBe(true);
    expect(deactivateWorkflow('t1')).toBe(false);
    expect(readWorkflowPromptBlock('t1')).toBeNull();
  });
});
