/**
 * 预算裁剪写入路径单测
 *
 * 锁定「只追加不删除」口径：裁剪只追加一条裁剪记录（目标 / 释放量 / 占位），
 * 被裁剪条目在条目序列中原样保留；释放量不足时放弃裁剪。
 */
import { applyBudgetTrim, BUDGET_TRIM_PLACEHOLDER } from '../applyBudgetTrim';
import { CONTEXT_ENTRY_VERSION, type ContextEntry, type MessageContextEntry } from '../types';

/** 构造消息条目 */
function makeMessage(id: string, content = '内容'): MessageContextEntry {
  return {
    id,
    parentId: null,
    timestamp: 1,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'message',
    role: 'tool',
    content,
  };
}

/** 按正文长度折算的 token 估算（4 字符 ≈ 1 token） */
function estimateByLength(entry: ContextEntry): number {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return Math.ceil(entry.content.length / 4);
  }
  return 0;
}

/** 固定 id 生成器 */
function fixedIdGenerator(id: string): () => string {
  return () => id;
}

describe('applyBudgetTrim · 达标裁剪', () => {
  it('追加裁剪记录并回报被裁剪条目与释放量', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa'), makeMessage('m2', 'bbbb')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1', 'm2'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_1'),
      now: 20,
    });

    expect(result.skipped).toBe(false);
    expect(result.trimEntry).not.toBeNull();
    expect(result.trimmedEntryIds).toEqual(['m1', 'm2']);
    expect(result.freedTokens).toBe(2);
    expect(result.entries).toHaveLength(3);
    expect(result.entries.slice(0, 2)).toEqual(entries);
  });

  it('裁剪条目记录目标 / 释放量 / 占位与版本', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_2'),
      now: 21,
    });

    expect(result.trimEntry?.id).toBe('btrim_2');
    expect(result.trimEntry?.kind).toBe('budget_trim');
    expect(result.trimEntry?.version).toBe(CONTEXT_ENTRY_VERSION);
    expect(result.trimEntry?.timestamp).toBe(21);
    expect(result.trimEntry?.targetTokens).toBe(0);
    expect(result.trimEntry?.freedTokens).toBe(1);
    expect(result.trimEntry?.trimmedEntryIds).toEqual(['m1']);
    expect(result.trimEntry?.placeholder).toBe(BUDGET_TRIM_PLACEHOLDER);
    expect(result.trimEntry?.parentId).toBe('m1');
  });

  it('累计到释放需求即停止（不裁剪多余候选）', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa'), makeMessage('m2', 'bbbb')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 1,
      candidateEntryIds: ['m1', 'm2'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_3'),
      now: 22,
    });

    expect(result.trimmedEntryIds).toEqual(['m1']);
    expect(result.freedTokens).toBe(1);
  });

  it('候选条目 id 不存在时跳过该候选', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa'), makeMessage('m2', 'bbbb')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 1,
      candidateEntryIds: ['missing', 'm1'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_4'),
      now: 23,
    });

    expect(result.skipped).toBe(false);
    expect(result.trimmedEntryIds).toEqual(['m1']);
    expect(result.freedTokens).toBe(1);
  });

  it('自定义占位文案生效', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      placeholder: '[已折叠]',
      createId: fixedIdGenerator('btrim_5'),
      now: 24,
    });

    expect(result.trimEntry?.placeholder).toBe('[已折叠]');
  });

  it('不修改入参数组且返回新数组', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_6'),
      now: 25,
    });

    expect(entries).toHaveLength(1);
    expect(result.entries).not.toBe(entries);
  });
});

describe('applyBudgetTrim · 放弃裁剪', () => {
  it('释放量不足最小释放量时不裁剪', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      minFreedTokens: 100,
      createId: fixedIdGenerator('btrim_7'),
      now: 26,
    });

    expect(result.skipped).toBe(true);
    expect(result.trimEntry).toBeNull();
    expect(result.trimmedEntryIds).toEqual([]);
    expect(result.freedTokens).toBe(0);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toBe(entries[0]);
  });

  it('无释放需求时不裁剪', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 100,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_8'),
      now: 27,
    });

    expect(result.skipped).toBe(true);
    expect(result.trimEntry).toBeNull();
    expect(result.entries).toHaveLength(1);
  });

  it('候选全部不存在时不裁剪', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['missing'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_9'),
      now: 28,
    });

    expect(result.skipped).toBe(true);
    expect(result.trimEntry).toBeNull();
    expect(result.freedTokens).toBe(0);
  });
});

describe('applyBudgetTrim · 默认估算与父子关系', () => {
  it('未传估算函数时按正文长度折算', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'abcd'), makeMessage('m2', 'efgh')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 1,
      candidateEntryIds: ['m1', 'm2'],
      createId: fixedIdGenerator('btrim_10'),
      now: 29,
    });

    expect(result.skipped).toBe(false);
    expect(result.trimmedEntryIds).toEqual(['m1']);
    expect(result.freedTokens).toBe(1);
  });

  it('父条目 id 缺省取末条条目 id', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa'), makeMessage('m2', 'bbbb')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 1,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_11'),
      now: 30,
    });

    expect(result.trimEntry?.parentId).toBe('m2');
  });

  it('显式传入父条目 id 时按传入值生效', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const result = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      parentId: 'root',
      createId: fixedIdGenerator('btrim_12'),
      now: 31,
    });

    expect(result.trimEntry?.parentId).toBe('root');
  });

  it('未注入 id 生成器时按时间戳与序号生成', () => {
    const entries: ContextEntry[] = [makeMessage('m1', 'aaaa')];
    const first = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      now: 1700000000000,
    });
    const second = applyBudgetTrim({
      entries,
      targetTokens: 0,
      candidateEntryIds: ['m1'],
      estimateTokens: estimateByLength,
      now: 1700000000000,
    });

    expect(first.trimEntry?.id).toMatch(/^btrim_1700000000000_\d+$/);
    expect(second.trimEntry?.id).toMatch(/^btrim_1700000000000_\d+$/);
    expect(second.trimEntry?.id).not.toBe(first.trimEntry?.id);
  });

  it('空条目序列时父条目 id 为 null', () => {
    const result = applyBudgetTrim({
      entries: [],
      targetTokens: 0,
      candidateEntryIds: [],
      estimateTokens: estimateByLength,
      createId: fixedIdGenerator('btrim_13'),
      now: 32,
    });

    expect(result.skipped).toBe(true);
    expect(result.entries).toHaveLength(0);
  });
});
