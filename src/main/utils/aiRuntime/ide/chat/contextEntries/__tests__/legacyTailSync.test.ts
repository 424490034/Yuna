/**
 * legacy 尾部账本同步回归：压缩 / 裁剪后不得出现 missing-entry
 *
 * 覆盖历史缺陷：withSteer 中含合并进来的历史消息（legacy tail），它们不在条目账本内，
 * 对其裁剪无法持久化，导致派生视图缺条目（missing-entry）并每步重复裁剪。
 */
import type { ModelMessage } from 'ai';
import { buildContext, deriveContextView } from '../buildContext';
import { checkEntryConsistency } from '../entryConsistency';
import { appendSteerEntry, appendStepMessages } from '../stepLedger';
import { initEntryLedger, syncLegacyTailIntoLedger } from '../sendPathWiring';
import type { ContextEntry } from '../types';

/** 构造一条普通用户消息 */
function userMessage(content: string): ModelMessage {
  return { role: 'user', content };
}

/** 构造一条助手消息 */
function assistantMessage(content: string): ModelMessage {
  return { role: 'assistant', content };
}

/** 取消息条目的正文（非消息条目返回空串） */
function messageContent(entry: ContextEntry): string {
  return entry.kind === 'message' ? entry.content : '';
}

/** 取指定问题码的条数 */
function issuesOfCode(entries: readonly ContextEntry[], code: string): number {
  const derived = buildContext(entries).messages;
  return checkEntryConsistency(entries, derived).issues.filter((issue) => issue.code === code).length;
}

describe('syncLegacyTailIntoLedger · 账号外消息入账', () => {
  it('把未入账的 legacy 尾部追加为消息条目', () => {
    const base = initEntryLedger([userMessage('开始')]);
    const withTail = syncLegacyTailIntoLedger(
      base,
      [userMessage('开始'), assistantMessage('已同步的回复'), userMessage('继续')],
      1_700_000_000_000,
    );

    expect(withTail.length).toBe(base.length + 2);
    expect(withTail.map(messageContent)).toEqual(['开始', '已同步的回复', '继续']);
    expect(withTail.every((entry) => entry.kind === 'message')).toBe(true);
  });

  it('已入账消息不重复追加（重复同步幂等）', () => {
    const tail = [userMessage('甲'), assistantMessage('乙')];
    const once = syncLegacyTailIntoLedger(initEntryLedger([]), tail, 1_700_000_000_000);
    const twice = syncLegacyTailIntoLedger(once, tail, 1_700_000_000_001);

    expect(twice.length).toBe(once.length);
    expect(twice).toBe(once);
  });

  it('同正文合法重复出现时按多重计数补齐差额', () => {
    const base = initEntryLedger([userMessage('重试')]);
    const synced = syncLegacyTailIntoLedger(
      base,
      [userMessage('重试'), userMessage('重试')],
      1_700_000_000_000,
    );

    expect(synced.filter((entry) => messageContent(entry) === '重试').length).toBe(2);
  });

  it('同步后派生视图与账本一致，无 missing-entry / content-mismatch', () => {
    const legacyTail = [userMessage('读文件'), assistantMessage('已读取 a.ts'), userMessage('继续')];
    // info 模拟 prepareStep 场景：withSteer 含大量 legacy 尾部，账本只记了首条
    const synced = syncLegacyTailIntoLedger(initEntryLedger([userMessage('读文件')]), legacyTail, 1);

    expect(deriveContextView(synced).items.length).toBe(synced.length);
    expect(issuesOfCode(synced, 'missing-entry')).toBe(0);
    expect(issuesOfCode(synced, 'content-mismatch')).toBe(0);
  });

  it('第二次同步同批尾部不产生新条目（下一步不再重复裁剪）', () => {
    const ledger = initEntryLedger([userMessage('开始')]);
    const tail = [assistantMessage('第一步'), userMessage('第二步')];
    const first = syncLegacyTailIntoLedger(ledger, tail, 1_700_000_000_000);
    const second = syncLegacyTailIntoLedger(first, tail, 1_700_000_000_100);

    expect(second.length).toBe(first.length);
    expect(issuesOfCode(second, 'missing-entry')).toBe(0);
  });

  it('空尾部返回原账本', () => {
    const ledger = initEntryLedger([userMessage('开始')]);
    expect(syncLegacyTailIntoLedger(ledger, [])).toBe(ledger);
  });

  it('steer 注入正文已由 steer 条目承载时不再登记为消息条目', () => {
    const ledger = appendSteerEntry(
      initEntryLedger([userMessage('任务')], 1),
      '【钩子附加上下文】\n事件',
      2,
    );
    const synced = syncLegacyTailIntoLedger(
      ledger,
      [userMessage('任务'), userMessage('【钩子附加上下文】\n事件')],
      3,
    );

    expect(synced).toBe(ledger);
    const view = deriveContextView(synced);
    expect(view.items.filter((item) => item.content === '【钩子附加上下文】\n事件')).toHaveLength(1);
  });

  it('多步累积响应与 steer 穿插时只追加新增响应，不重复工具调用', () => {
    const step1: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: { query: 'x' } },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'lookup',
            output: { type: 'text', value: 'r1' },
          },
        ],
      },
    ];
    let ledger = initEntryLedger([userMessage('查询')], 1000);
    ledger = appendStepMessages(ledger, step1, 2000);
    // info 模拟第二步 prepareStep：先登记待注入 steer，再同步 SDK 累积响应与注入文本
    ledger = appendSteerEntry(ledger, '钩子上下文', 2100);
    const synced = syncLegacyTailIntoLedger(
      ledger,
      [userMessage('查询'), ...step1, userMessage('钩子上下文')],
      2200,
    );
    expect(synced).toBe(ledger);
    // info 第二步响应：SDK 返回第一步累积前缀 + 本步新文本
    ledger = appendStepMessages(
      synced,
      [...step1, { role: 'assistant', content: [{ type: 'text', text: '完成' }] }],
      3000,
    );

    const messageEntries = ledger.filter((entry) => entry.kind === 'message');
    expect(messageEntries).toHaveLength(4);
    const toolCallIds = messageEntries.flatMap((entry) =>
      entry.kind === 'message' && entry.blocks
        ? entry.blocks.flatMap((block) =>
            block.type === 'tool-call' ? [block.toolCallId] : [],
          )
        : [],
    );
    expect(toolCallIds).toEqual(['call-1']);
    expect(deriveContextView(ledger).items.map((item) => item.content)).toEqual([
      '查询',
      'lookup({"query":"x"})',
      '{"type":"text","value":"r1"}',
      '完成',
      '钩子上下文',
    ]);
  });

  it('同 toolCallId 的展示剥离差异不重复登记工具消息', () => {
    const base = initEntryLedger(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'read',
              output: { type: 'text', value: '已读取正文' },
            },
          ],
        },
      ],
      1,
    );
    const synced = syncLegacyTailIntoLedger(
      base,
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'read',
              output: { type: 'text', value: '已读取正文\n渲染尾注' },
            },
          ],
        },
      ],
      2,
    );

    expect(synced).toBe(base);
  });
});
