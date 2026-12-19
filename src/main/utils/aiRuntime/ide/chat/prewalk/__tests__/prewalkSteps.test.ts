/**
 * prewalk 内置步骤测试
 *
 * 内置步骤复用真实核验函数：账本一致性（checkEntryConsistency）与上下文预算
 * （estimateHistoryTokens + computeCompactTokenLimit），本文件验证其真实产出。
 */
import { initEntryLedger } from '../../contextEntries/sendPathWiring';
import type { ContextEntry } from '../../contextEntries/types';
import { BUILTIN_PREWALK_STEPS, CONTEXT_BUDGET_STEP_ID, LEDGER_CONSISTENCY_STEP_ID } from '../prewalkSteps';
import type { PrewalkStepContext } from '../prewalkTypes';

/** 由消息序列构造账本（与生产发送基线同口径） */
function buildEntries(messages: Array<{ role: 'user' | 'assistant'; content: string }>): ContextEntry[] {
  return initEntryLedger(messages.map((message) => ({ ...message })));
}

/** 构造步骤上下文（账本场景） */
function buildLedgerContext(
  entries: ContextEntry[],
  sendMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
): PrewalkStepContext {
  return {
    threadId: 't-steps',
    modelId: '',
    vendorId: '',
    entries,
    sendMessages: sendMessages.map((message) => ({ ...message })),
    systemText: 'sys',
    contextWindowTokens: 100000,
    maxOutputTokens: 8192,
  };
}

describe('内置步骤清单', () => {
  it('包含账本一致性与上下文预算两个真实核验步骤', () => {
    expect(BUILTIN_PREWALK_STEPS.map((step) => step.id)).toEqual([
      LEDGER_CONSISTENCY_STEP_ID,
      CONTEXT_BUDGET_STEP_ID,
    ]);
  });
});

describe('账本一致性预检', () => {
  const step = BUILTIN_PREWALK_STEPS[0]!;

  it('账本与发送基线一致时产出 ok', async () => {
    const messages = [
      { role: 'user' as const, content: '你好' },
      { role: 'assistant' as const, content: '答复' },
    ];
    const outcome = await step.run(buildLedgerContext(buildEntries(messages), messages));
    expect(outcome.status).toBe('ok');
    expect(outcome.issues).toEqual([]);
  });

  it('发送正文被篡改时产出 warn 并携带问题码', async () => {
    const messages = [
      { role: 'user' as const, content: '你好' },
      { role: 'assistant' as const, content: '答复' },
    ];
    const tampered = messages.map((message) => ({ ...message }));
    tampered[1] = { role: 'assistant', content: '被篡改的答复' };
    const outcome = await step.run(buildLedgerContext(buildEntries(messages), tampered));
    expect(outcome.status).toBe('warn');
    expect(outcome.issues.length).toBeGreaterThan(0);
  });
});

describe('上下文预算预检', () => {
  const step = BUILTIN_PREWALK_STEPS[1]!;

  it('估算未超压缩触发线时产出 ok 并携带度量', async () => {
    const context: PrewalkStepContext = {
      threadId: 't-budget',
      modelId: '',
      vendorId: '',
      entries: [],
      sendMessages: [{ role: 'user', content: '短消息' }],
      systemText: '短系统提示',
      contextWindowTokens: 100000,
      maxOutputTokens: 8192,
    };
    const outcome = await step.run(context);
    expect(outcome.status).toBe('ok');
    expect(outcome.metrics?.estimatedTokens).toBeGreaterThan(0);
    expect(outcome.metrics?.limitTokens).toBeGreaterThan(0);
  });

  it('估算超压缩触发线时产出 warn（over-budget）', async () => {
    const context: PrewalkStepContext = {
      threadId: 't-budget',
      modelId: '',
      vendorId: '',
      entries: [],
      sendMessages: [{ role: 'user', content: '内容'.repeat(2000) }],
      systemText: '系统'.repeat(2000),
      contextWindowTokens: 1000,
      maxOutputTokens: 500,
    };
    const outcome = await step.run(context);
    expect(outcome.status).toBe('warn');
    expect(outcome.issues[0]?.code).toBe('over-budget');
  });
});
