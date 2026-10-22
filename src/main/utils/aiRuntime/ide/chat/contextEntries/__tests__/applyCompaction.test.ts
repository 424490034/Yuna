/**
 * 压缩写入路径单测
 *
 * 锁定「只追加不删除」口径：压缩只追加一条压缩记录，原消息条目一条不删，
 * 被摘要遮蔽的条目以 id 列表形式回报，原数组不被修改。
 */
import { applyCompaction } from '../applyCompaction';
import { CONTEXT_ENTRY_VERSION, type ContextEntry, type MessageContextEntry } from '../types';

/** 构造消息条目 */
function makeMessage(id: string, content = '内容'): MessageContextEntry {
  return {
    id,
    parentId: null,
    timestamp: 1,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'message',
    role: 'user',
    content,
  };
}

/** 构造标签条目（非消息型） */
function makeLabel(id: string): ContextEntry {
  return {
    id,
    parentId: null,
    timestamp: 1,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'label',
    label: id,
  };
}

/** 固定 id 生成器 */
function fixedIdGenerator(id: string): () => string {
  return () => id;
}

describe('applyCompaction · 追加口径', () => {
  it('追加压缩记录且原消息一条不删', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2'), makeMessage('m3')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm3',
      tokensBefore: 900,
      createId: fixedIdGenerator('cmp_1'),
      now: 123,
    });

    expect(result.preservedAll).toBe(true);
    expect(result.entries).toHaveLength(4);
    expect(result.entries.slice(0, 3)).toEqual(entries);
    expect(result.compactionEntry.id).toBe('cmp_1');
    expect(result.compactionEntry.kind).toBe('compaction');
    expect(result.compactionEntry.version).toBe(CONTEXT_ENTRY_VERSION);
    expect(result.compactionEntry.timestamp).toBe(123);
    expect(result.compactionEntry.summary).toBe('摘要正文');
    expect(result.compactionEntry.firstKeptEntryId).toBe('m3');
    expect(result.compactionEntry.tokensBefore).toBe(900);
  });

  it('不修改入参数组且返回新数组', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm2',
      tokensBefore: 100,
      createId: fixedIdGenerator('cmp_2'),
      now: 5,
    });

    expect(entries).toHaveLength(2);
    expect(result.entries).not.toBe(entries);
    expect(result.entries.slice(0, 2)).toEqual(entries);
  });

  it('摘要为空时仍然追加记录', () => {
    const entries: ContextEntry[] = [makeMessage('m1')];
    const result = applyCompaction({
      entries,
      summary: '',
      firstKeptEntryId: 'm1',
      tokensBefore: 10,
      createId: fixedIdGenerator('cmp_3'),
      now: 7,
    });

    expect(result.entries).toHaveLength(2);
    expect(result.compactionEntry.summary).toBe('');
    expect(result.preservedAll).toBe(true);
  });
});

describe('applyCompaction · 遮蔽条目', () => {
  it('回报首个保留条目之前的消息条目 id（按顺序）', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2'), makeMessage('m3')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm3',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_4'),
      now: 8,
    });

    expect(result.shadowedEntryIds).toEqual(['m1', 'm2']);
  });

  it('遮蔽列表不含非消息条目', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeLabel('l1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm2',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_5'),
      now: 9,
    });

    expect(result.shadowedEntryIds).toEqual(['m1']);
  });

  it('首个保留条目为首条时没有遮蔽条目', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_6'),
      now: 10,
    });

    expect(result.shadowedEntryIds).toEqual([]);
  });

  it('保留条目 id 未命中时遮蔽列表为空', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'missing',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_7'),
      now: 11,
    });

    expect(result.shadowedEntryIds).toEqual([]);
    expect(result.entries).toHaveLength(3);
  });
});

describe('applyCompaction · 父子关系与可选字段', () => {
  it('父条目 id 缺省取末条条目 id', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm2',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_8'),
      now: 12,
    });

    expect(result.compactionEntry.parentId).toBe('m2');
  });

  it('空条目序列时父条目 id 为 null', () => {
    const result = applyCompaction({
      entries: [],
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 0,
      createId: fixedIdGenerator('cmp_9'),
      now: 13,
    });

    expect(result.compactionEntry.parentId).toBeNull();
    expect(result.entries).toHaveLength(1);
  });

  it('显式传入父条目 id 时按传入值生效', () => {
    const entries: ContextEntry[] = [makeMessage('m1'), makeMessage('m2')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm2',
      tokensBefore: 300,
      parentId: 'root',
      createId: fixedIdGenerator('cmp_10'),
      now: 14,
    });

    expect(result.compactionEntry.parentId).toBe('root');
  });

  it('可选字段缺省时不写入条目', () => {
    const entries: ContextEntry[] = [makeMessage('m1')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 300,
      createId: fixedIdGenerator('cmp_11'),
      now: 15,
    });

    expect(Object.prototype.hasOwnProperty.call(result.compactionEntry, 'tokensAfter')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.compactionEntry, 'method')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.compactionEntry, 'line')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.compactionEntry, 'signature')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.compactionEntry, 'warning')).toBe(false);
  });

  it('未注入 id 生成器时按时间戳与序号生成', () => {
    const entries: ContextEntry[] = [makeMessage('m1')];
    const first = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 300,
      now: 1700000000000,
    });
    const second = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 300,
      now: 1700000000000,
    });

    expect(first.compactionEntry.id).toMatch(/^cmp_1700000000000_\d+$/);
    expect(second.compactionEntry.id).toMatch(/^cmp_1700000000000_\d+$/);
    expect(second.compactionEntry.id).not.toBe(first.compactionEntry.id);
  });

  it('可选字段传入时原样透传', () => {
    const entries: ContextEntry[] = [makeMessage('m1')];
    const result = applyCompaction({
      entries,
      summary: '摘要正文',
      firstKeptEntryId: 'm1',
      tokensBefore: 300,
      tokensAfter: 120,
      method: 'fallback',
      line: 'native',
      signature: 'sig-block',
      warning: '压缩降级',
      createId: fixedIdGenerator('cmp_12'),
      now: 16,
    });

    expect(result.compactionEntry.tokensAfter).toBe(120);
    expect(result.compactionEntry.method).toBe('fallback');
    expect(result.compactionEntry.line).toBe('native');
    expect(result.compactionEntry.signature).toBe('sig-block');
    expect(result.compactionEntry.warning).toBe('压缩降级');
  });
});
