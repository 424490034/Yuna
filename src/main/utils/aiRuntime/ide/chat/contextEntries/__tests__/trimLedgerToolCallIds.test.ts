/**
 * 轮内裁剪记账回归：必须按真实被裁 toolCallId 定位条目
 *
 * 覆盖历史缺陷：调用方按「账本前 N 条消息」记账，与实际被裁的「最旧大工具结果」
 * 不对应，导致下一步重新裁同一批结果并反复改写前缀（缓存失效 + 压缩死循环）。
 */
import type { ModelMessage } from 'ai';
import {
  compactModelMessagesForStep,
  MID_TURN_TRIM_LEDGER_PLACEHOLDER,
} from '../../chatContextCore';
import { TOOL_RESULT_PRUNE_MARKER } from '../../toolResultDeterministicPruneCore';
import { checkEntryConsistency } from '../entryConsistency';
import {
  deriveStepMessages,
  initEntryLedger,
  recordTrimIntoLedger,
  resolveEntryIdsByToolCallIds,
  syncLegacyTailIntoLedger,
} from '../sendPathWiring';
import { deriveContextView } from '../buildContext';
import type { ContextEntry } from '../types';

/** 构造一条大体积工具结果消息 */
function toolResultMessage(toolCallId: string, toolName: string, value: string): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId,
        toolName,
        output: { type: 'text', value },
      },
    ],
  };
}

/** 构造三条大工具结果的历史（最后一条视为最新轮，不参与裁剪） */
function buildHistory(): ModelMessage[] {
  const big = 'x'.repeat(20_000);
  return [
    { role: 'user', content: '开始' },
    {
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: 'call-a', toolName: 'read', input: { path: 'a.ts' } }],
    },
    toolResultMessage('call-a', 'read', big),
    {
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: 'call-b', toolName: 'grep', input: { pattern: 'b' } }],
    },
    toolResultMessage('call-b', 'grep', big),
    {
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: 'call-c', toolName: 'glob', input: { pattern: 'c' } }],
    },
    toolResultMessage('call-c', 'glob', big),
    { role: 'user', content: '继续' },
  ];
}

describe('轮内裁剪记账按 toolCallId 精确定位', () => {
  it('返回实际被裁 toolCallId，且能反查到对应工具结果条目', () => {
    const entries = initEntryLedger(buildHistory(), 1_000);
    const messages = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const trimmed = compactModelMessagesForStep(messages, {
      tokenLimit: 2_000,
      toolResultBudgetTokens: 1_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
      deterministicPrune: false,
    });

    expect(trimmed).not.toBeNull();
    expect(trimmed!.trimmedToolCallIds.length).toBeGreaterThan(0);
    // info 被裁的是最旧的大工具结果，不是账本前 N 条消息（首条是 user）
    expect(trimmed!.trimmedToolCallIds).not.toContain('call-c');
    const ids = resolveEntryIdsByToolCallIds(entries, trimmed!.trimmedToolCallIds);
    expect(ids).toHaveLength(trimmed!.trimmedToolCallIds.length);
    const userEntryId = entries.find((entry) => entry.kind === 'message' && entry.role === 'user')?.id;
    expect(ids).not.toContain(userEntryId);
  });

  it('记账后派生视图已含裁剪占位，二次裁剪收敛为 null 且一致性通过', () => {
    let entries: ContextEntry[] = initEntryLedger(buildHistory(), 1_000);
    const options = {
      tokenLimit: 2_000,
      toolResultBudgetTokens: 1_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
      deterministicPrune: false,
    };
    const firstMessages = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const trimmed = compactModelMessagesForStep(firstMessages, options);
    expect(trimmed).not.toBeNull();

    const trimmedEntryIds = resolveEntryIdsByToolCallIds(entries, trimmed!.trimmedToolCallIds);
    entries = recordTrimIntoLedger(entries, {
      targetTokens: options.tokenLimit,
      freedTokens: trimmed!.freedTokens,
      trimmedEntryIds,
      placeholder: MID_TURN_TRIM_LEDGER_PLACEHOLDER,
    });

    const nextMessages = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    // info 真实超长结果已在派生视图被占位替换
    const placeholderHit = nextMessages.some(
      (message) =>
        message.role === 'tool' &&
        JSON.stringify(message.content).includes(MID_TURN_TRIM_LEDGER_PLACEHOLDER),
    );
    expect(placeholderHit).toBe(true);
    // info 第二次裁剪不应再动同一批结果
    const second = compactModelMessagesForStep(nextMessages, options);
    expect(second).toBeNull();
    // info 账本与发送视图一致（无 content-mismatch）
    const report = checkEntryConsistency(entries, nextMessages);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
    expect(deriveContextView(entries).trimmedEntryIds.length).toBeGreaterThan(0);
  });

  it('确定性裁剪记账按 toolCallId 回放头尾与标记（不整条占位覆盖）', () => {
    const history = buildHistory();
    let entries: ContextEntry[] = initEntryLedger(history, 1_000);
    const options = {
      tokenLimit: 12_000,
      toolResultBudgetTokens: 100_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
    };
    const firstMessages = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const trimmed = compactModelMessagesForStep(firstMessages, {
      tokenLimit: 12_000,
      toolResultBudgetTokens: 100_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
    });
    expect(trimmed).not.toBeNull();
    // info 默认确定性裁剪逐条处理超阈值结果（含最新轮），三条均保留头尾标记
    expect(trimmed!.trimmedResultCount).toBe(3);
    expect(trimmed!.deadEnd).toBe(false);
    expect(trimmed!.trimmedReplacements).toHaveLength(3);
    for (const replacement of trimmed!.trimmedReplacements) {
      expect(replacement.output).toMatchObject({ type: 'text' });
      const replacementText =
        replacement.output && typeof replacement.output === 'object' && 'value' in replacement.output
          ? String((replacement.output as { value?: unknown }).value ?? '')
          : '';
      expect(replacementText).toContain(TOOL_RESULT_PRUNE_MARKER);
      expect(replacementText).not.toContain(MID_TURN_TRIM_LEDGER_PLACEHOLDER);
    }

    const trimmedEntryIds = resolveEntryIdsByToolCallIds(entries, trimmed!.trimmedToolCallIds);
    expect(trimmedEntryIds).toHaveLength(3);
    entries = recordTrimIntoLedger(entries, {
      targetTokens: options.tokenLimit,
      freedTokens: trimmed!.freedTokens,
      trimmedEntryIds,
      placeholder: MID_TURN_TRIM_LEDGER_PLACEHOLDER,
      replacements: trimmed!.trimmedReplacements,
    });

    const derived = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const serialized = JSON.stringify(derived);
    expect(serialized).toContain('[... tool result middle pruned ...]');
    expect(serialized).not.toContain(MID_TURN_TRIM_LEDGER_PLACEHOLDER);
    // info 账本与发送视图逐块一致，且二次裁剪收敛
    const report = checkEntryConsistency(entries, derived);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
    expect(compactModelMessagesForStep(derived, options)).toBeNull();
  });
});

describe('legacy 尾部未入账 → 缺失条目与重复裁剪', () => {
  it('未同步入账时被裁工具结果在账本中定位为空（死路停驻而非记空目标）', () => {
    // info 复现线上形态：账本只覆盖早前轮次，本轮合并进来的 legacy 历史尚未入账。
    // info 此时裁剪仍会发生，但被裁 toolCallId 在账本里查不到条目 → 记账只能写空目标，
    // info 派生视图随之无法回放占位，下一步重复裁同一批结果（stepTrimmed 每步非零）
    const history = buildHistory();
    const entries = initEntryLedger(history.slice(0, 1), 1_000);
    const sendMessages = deriveStepMessages({ mode: 'legacy', entries, legacyMessages: history });
    const trimmed = compactModelMessagesForStep(sendMessages, {
      tokenLimit: 2_000,
      toolResultBudgetTokens: 1_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
    });
    expect(trimmed).not.toBeNull();
    expect(trimmed!.trimmedToolCallIds.length).toBeGreaterThan(0);
    expect(resolveEntryIdsByToolCallIds(entries, trimmed!.trimmedToolCallIds)).toHaveLength(0);
  });

  it('同步入账后缺失条目消失，且被裁工具结果可在账本中定位', () => {
    const history = buildHistory();
    let entries: ContextEntry[] = initEntryLedger(history.slice(0, 1), 1_000);
    entries = syncLegacyTailIntoLedger(entries, history, 2_000);
    const sendMessages = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const report = checkEntryConsistency(entries, sendMessages);
    expect(report.issues.filter((issue) => issue.code === 'missing-entry')).toHaveLength(0);

    const options = {
      tokenLimit: 2_000,
      toolResultBudgetTokens: 1_000,
      cacheWarmSuffixTokens: 0,
      cacheCold: true,
    };
    const trimmed = compactModelMessagesForStep(sendMessages, options);
    expect(trimmed).not.toBeNull();
    const ids = resolveEntryIdsByToolCallIds(entries, trimmed!.trimmedToolCallIds);
    // info 每条被裁工具结果都能落到账本条目上（否则记账为空目标、每步重复裁同一批）
    expect(ids).toHaveLength(trimmed!.trimmedToolCallIds.length);
    entries = recordTrimIntoLedger(entries, {
      targetTokens: options.tokenLimit,
      freedTokens: trimmed!.freedTokens,
      trimmedEntryIds: ids,
      placeholder: MID_TURN_TRIM_LEDGER_PLACEHOLDER,
    });
    const next = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    // info 记账后二次裁剪收敛（不再释放同样的体积）
    expect(compactModelMessagesForStep(next, options)).toBeNull();
  });
});
