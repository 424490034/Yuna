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
import { checkEntryConsistency } from '../entryConsistency';
import {
  deriveStepMessages,
  initEntryLedger,
  recordTrimIntoLedger,
  resolveEntryIdsByToolCallIds,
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
});
