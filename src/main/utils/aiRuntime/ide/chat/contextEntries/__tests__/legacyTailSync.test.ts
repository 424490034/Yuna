/**
 * legacy 尾部账本同步回归：压缩 / 裁剪后不得出现 missing-entry
 *
 * 覆盖历史缺陷：withSteer 中含合并进来的历史消息（legacy tail），它们不在条目账本内，
 * 对其裁剪无法持久化，导致派生视图缺条目（missing-entry）并每步重复裁剪。
 */
import type { ModelMessage } from 'ai';
import { buildContext, deriveContextView } from '../buildContext';
import { checkEntryConsistency } from '../entryConsistency';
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
});
