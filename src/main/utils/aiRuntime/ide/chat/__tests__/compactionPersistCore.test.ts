import { resolveFirstKeptEntryId, persistCompactionEntryCore, type CompactionPersistDeps } from '../compactionPersistCore';
import type { SessionStoreMessage } from '../../session/sessionStoreCore';

// info 压缩提示卡（compaction 投影，不落盘）
const card = (id: string, content: string): SessionStoreMessage => ({
  id,
  role: 'user',
  content,
  meta: { compaction: { level: 'summary', compressedCount: 1, keptCount: 1, at: 1 } },
});

describe('compactionPersistCore.resolveFirstKeptEntryId', () => {
  const prev: SessionStoreMessage[] = [
    { id: 'm1', role: 'user', content: 'a' },
    { id: 'm2', role: 'assistant', content: 'b' },
    card('c-1', '上轮摘要'),
    { id: 'm3', role: 'user', content: 'c' },
    { id: 'm4', role: 'assistant', content: 'd' },
  ];

  it('retainedFrom 指向真实消息时直接返回该 id', () => {
    expect(resolveFirstKeptEntryId(prev, 1)).toBe('m2');
  });

  it('retainedFrom 指向压缩卡时跳到其后第一条真实消息', () => {
    expect(resolveFirstKeptEntryId(prev, 2)).toBe('m3');
  });

  it('retainedFrom 及其后全是压缩卡时返回 undefined', () => {
    const onlyCards: SessionStoreMessage[] = [{ id: 'a1', role: 'user', content: 'a' }, card('c-1', 'x'), card('c-2', 'y')];
    expect(resolveFirstKeptEntryId(onlyCards, 1)).toBeUndefined();
  });

  it('retainedFrom 越界返回 undefined', () => {
    expect(resolveFirstKeptEntryId(prev, prev.length)).toBeUndefined();
    expect(resolveFirstKeptEntryId(prev, -1)).toBeUndefined();
  });

  it('无压缩卡的普通历史返回 retainedFrom 位置 id', () => {
    const plain: SessionStoreMessage[] = [
      { id: 'p1', role: 'user', content: 'x' },
      { id: 'p2', role: 'assistant', content: 'y' },
    ];
    expect(resolveFirstKeptEntryId(plain, 1)).toBe('p2');
  });
});

describe('compactionPersistCore.persistCompactionEntryCore', () => {
  const prev: SessionStoreMessage[] = [
    { id: 'm1', role: 'user', content: 'a' },
    { id: 'm2', role: 'assistant', content: 'b' },
    { id: 'm3', role: 'user', content: 'c' },
  ];

  /** 记录调用顺序的替身依赖 */
  const buildDeps = (overrides?: Partial<CompactionPersistDeps>): { deps: CompactionPersistDeps; calls: string[] } => {
    const calls: string[] = [];
    const deps: CompactionPersistDeps = {
      syncSnapshot: async () => {
        calls.push('sync');
        return { appended: 0 };
      },
      appendCompaction: async () => {
        calls.push('append');
        return { id: 'cmp-1', parentId: 'm3', ok: true };
      },
      ...overrides,
    };
    return { deps, calls };
  };

  it('先镜像压缩前原文，再追加 compaction entry', async () => {
    const { deps, calls } = buildDeps();
    await persistCompactionEntryCore(deps, { prev, retainedFrom: 1, summaryText: '摘要', tokensBefore: 100 });
    expect(calls).toEqual(['sync', 'append']);
  });

  it('追加时携带解析后的 firstKeptEntryId（跳过压缩卡）', async () => {
    const seen: Array<{ summary: string; firstKeptEntryId: string; tokensBefore: number }> = [];
    const { deps } = buildDeps({
      appendCompaction: async (args) => {
        seen.push(args);
        return { id: 'cmp-1', parentId: 'm3', ok: true };
      },
    });
    await persistCompactionEntryCore(deps, { prev, retainedFrom: 1, summaryText: '摘要', tokensBefore: 100 });
    expect(seen).toEqual([{ summary: '摘要', firstKeptEntryId: 'm2', tokensBefore: 100 }]);
  });

  it('无法解析首个保留 entry 时只镜像不追加压缩标记', async () => {
    const { deps, calls } = buildDeps();
    const cardsOnly = [prev[0], card('c-1', 'x')];
    const r = await persistCompactionEntryCore(deps, { prev: cardsOnly, retainedFrom: 1, summaryText: '摘要', tokensBefore: 100 });
    expect(calls).toEqual(['sync']);
    expect(r.entryId).toBeUndefined();
  });

  it('压缩标记写入失败时返回空结果', async () => {
    const { deps } = buildDeps({
      appendCompaction: async () => ({ id: 'cmp-1', parentId: null, ok: false }),
    });
    const r = await persistCompactionEntryCore(deps, { prev, retainedFrom: 1, summaryText: '摘要', tokensBefore: 100 });
    expect(r.entryId).toBeUndefined();
  });

  it('压缩标记写入成功时返回 entry id（供卡片回填边界标识）', async () => {
    const { deps } = buildDeps();
    const r = await persistCompactionEntryCore(deps, { prev, retainedFrom: 1, summaryText: '摘要', tokensBefore: 100 });
    expect(r.entryId).toBe('cmp-1');
  });
});
