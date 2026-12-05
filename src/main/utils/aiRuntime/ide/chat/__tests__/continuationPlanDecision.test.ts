/**
 * 计划轮末决策提醒单测：判定、续跑原因优先级、nudge 文本与目录资源。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../../prompts/builtinPromptCatalog';
import {
  isPlanAwaitingDecision,
  resolveContinuationReason,
  type ContinuationGuardContext,
} from '../continuationCore';
import { buildContinuationNudge, type ContinuationNudgeTexts } from '../continuationNudgeCore';

/** 仓库内真实资源根 */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

/** 最小守卫上下文 */
function baseCtx(overrides: Partial<ContinuationGuardContext>): ContinuationGuardContext {
  return {
    enabled: true,
    goalActive: false,
    isRunning: false,
    hasPendingUserInput: false,
    hasRunningAsyncJobs: false,
    hasPendingFollowUps: false,
    hasActiveSubagent: false,
    hasPendingGate: false,
    round: 0,
    maxRounds: 3,
    completion: 'text-stop',
    stepExhausted: false,
    hasUnfinishedTodo: false,
    unexpectedStop: undefined,
    ...overrides,
  };
}

describe('isPlanAwaitingDecision', () => {
  it('plan 模式且未调用计划工具为真', () => {
    expect(isPlanAwaitingDecision({ mode: 'plan', toolNames: ['read'] })).toBe(true);
    expect(isPlanAwaitingDecision({ mode: 'plan', toolNames: [] })).toBe(true);
  });

  it('已提交草稿或已提问为假', () => {
    expect(isPlanAwaitingDecision({ mode: 'plan', toolNames: ['plan_submit_draft'] })).toBe(false);
    expect(isPlanAwaitingDecision({ mode: 'plan', toolNames: ['ask_plan_question'] })).toBe(false);
  });

  it('非 plan 模式为假', () => {
    expect(isPlanAwaitingDecision({ mode: 'agent', toolNames: [] })).toBe(false);
  });
});

describe('resolveContinuationReason 计划决策优先级', () => {
  it('planAwaitingDecision 命中 plan-decision', () => {
    expect(resolveContinuationReason(baseCtx({ planAwaitingDecision: true }))).toBe('plan-decision');
  });

  it('步数耗尽（budget）优先于计划决策', () => {
    expect(
      resolveContinuationReason(baseCtx({ planAwaitingDecision: true, stepExhausted: true })),
    ).toBe('budget');
  });

  it('空停优先于计划决策', () => {
    expect(
      resolveContinuationReason(baseCtx({ planAwaitingDecision: true, completion: 'empty-stop' })),
    ).toBe('empty-stop');
  });
});

describe('buildContinuationNudge plan-decision', () => {
  it('选取计划决策文本并附阶梯标注', () => {
    const texts: ContinuationNudgeTexts = {
      transportTruncated: 't',
      pausedTurn: 'p',
      emptyStop: 'e',
      unexpectedStop: 'u',
      budget: 'b',
      planDecision: 'PLAN_DECISION_MARKER',
      inlineEdit: 'i',
      unfinishedTodo: 'todo',
      manualContinue: 'm',
    };
    const out = buildContinuationNudge({ reason: 'plan-decision', round: 1, maxRounds: 3, texts });
    expect(out).toContain('PLAN_DECISION_MARKER');
    expect(out).toContain('Attempt #1/3');
    expect(out).toContain('<system-injection>');
  });
});

describe('目录资源 runtime.continuation.planDecision', () => {
  it('存在且含计划工具指引、无引擎专属标识', () => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    const def = getBuiltinPrompt('runtime.continuation.planDecision');
    expect(def).not.toBeNull();
    const text = def?.defaultText ?? '';
    expect(text).toContain('plan_submit_draft');
    expect(text).toContain('ask_plan_question');
    expect(text).not.toContain('omp://');
  });
});
