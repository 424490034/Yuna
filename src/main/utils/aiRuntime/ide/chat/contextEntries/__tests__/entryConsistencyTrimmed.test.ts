/**
 * 一致性核验回归：已裁剪条目不得被误判为缺失条目
 *
 * 覆盖线上形态（missing-entry×4）：账本记录了 budget_trim 后，派生视图里该条目
 * 的正文本已替换为占位符；若对照的发送序列仍是裁剪前正文（prepareStep 开头的
 * 原始 legacy 数组），占位符在出站序列中必然找不到 → 每步误报 missing-entry，
 * 进而触发失败关闭停驻，整轮压缩/裁剪被无谓中止。
 */
import type { ModelMessage } from 'ai';
import { checkEntryConsistency } from '../entryConsistency';
import { initEntryLedger, recordTrimIntoLedger } from '../sendPathWiring';
import { deriveStepMessages } from '../sendPathWiring';
import type { ContextEntry } from '../types';

/** 构造一条大体积工具结果消息 */
function toolResultMessage(toolCallId: string, value: string): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId,
        toolName: 'read',
        output: { type: 'text', value },
      },
    ],
  };
}

/** 构造带一条工具结果的历史 */
function buildHistory(): ModelMessage[] {
  return [
    { role: 'user', content: '开始' },
    {
      role: 'assistant',
      content: [
        { type: 'tool-call', toolCallId: 'call-a', toolName: 'read', input: { path: 'a.ts' } },
      ],
    },
    toolResultMessage('call-a', 'const a = 1;'),
    { role: 'assistant', content: '已读取 a.ts' },
  ];
}

/** 取账本中工具结果条目的 id */
function toolEntryId(entries: readonly ContextEntry[]): string {
  const entry = entries.find(
    (item) => item.kind === 'message' && item.role === 'tool',
  );
  return entry?.id ?? '';
}

describe('checkEntryConsistency · 已裁剪条目', () => {
  it('裁剪记账后，对照裁剪前正文的出站序列不报 missing-entry', () => {
    const history = buildHistory();
    const base = initEntryLedger(history, 1_000);
    const entries = recordTrimIntoLedger(base, {
      targetTokens: 1_000,
      freedTokens: 200,
      trimmedEntryIds: [toolEntryId(base)],
    });
    // info 复现 prepareStep 开头：出站序列仍是账本派生前的原始消息数组
    const report = checkEntryConsistency(entries, history);
    expect(report.issues.filter((issue) => issue.code === 'missing-entry')).toHaveLength(0);
  });

  it('裁剪记账后按账本派生的出站序列同样不报缺失条目', () => {
    const history = buildHistory();
    const base = initEntryLedger(history, 1_000);
    const entries = recordTrimIntoLedger(base, {
      targetTokens: 1_000,
      freedTokens: 200,
      trimmedEntryIds: [toolEntryId(base)],
    });
    const derived = deriveStepMessages({ mode: 'entry', entries, legacyMessages: [] });
    const report = checkEntryConsistency(entries, derived);
    expect(report.ok).toBe(true);
  });

  it('未裁剪条目真正缺失时仍报 missing-entry（核验未被放宽）', () => {
    const history = buildHistory();
    const base = initEntryLedger(history, 1_000);
    const entries = recordTrimIntoLedger(base, {
      targetTokens: 1_000,
      freedTokens: 200,
      trimmedEntryIds: [toolEntryId(base)],
    });
    // info 出站序列丢掉末条助手消息：非裁剪条目缺失必须仍被检出
    const truncated = history.slice(0, history.length - 1);
    const report = checkEntryConsistency(entries, truncated);
    expect(report.issues.some((issue) => issue.code === 'missing-entry')).toBe(true);
  });
});
