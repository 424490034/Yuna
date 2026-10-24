import {
  buildBranch,
  entriesToMessages,
  inferLeaf,
  migrateLegacySessionEntry,
  type SessionEntry,
} from './sessionEntriesCore';

/** 构造线性 entry 链 e1 <- e2 <- e3 */
function linearChain(): SessionEntry[] {
  return [
    { id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    { id: 'e2', parentId: 'e1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    { id: 'e3', parentId: 'e2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
  ];
}

describe('sessionEntriesCore', () => {
  it('inferLeaf：末条 entry 为 leaf', () => {
    expect(inferLeaf(linearChain())).toBe('e3');
  });

  it('inferLeaf：model_usage.activeLeafId 覆盖末条推断', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'u1', parentId: 'e3', timestamp: 4, kind: 'model_usage', activeLeafId: 'e2' },
    ];
    expect(inferLeaf(entries)).toBe('e2');
  });

  it('buildBranch：从 leaf 回溯到 fromId（按时间正序）', () => {
    const entries = linearChain();
    expect(buildBranch(entries, 'e1').map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(buildBranch(entries, 'e2').map((e) => e.id)).toEqual(['e2', 'e3']);
  });

  it('分叉：branch_summary 后从分叉点取新分支', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'e4', parentId: 'e1', timestamp: 5, kind: 'message', role: 'assistant', content: 'alt' },
    ];
    // info leaf = e4，回溯到 e1
    expect(buildBranch(entries, 'e1').map((e) => e.id)).toEqual(['e1', 'e4']);
  });

  it('entriesToMessages：仅取 message 且按 branch 顺序', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'c1', parentId: 'e3', timestamp: 6, kind: 'compaction', summary: 's', firstKeptEntryId: 'e2', tokensBefore: 10 },
    ];
    const messages = entriesToMessages(entries);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[2].content).toBe('c');
  });
});

describe('migrateLegacySessionEntry', () => {
  it('type 别名与 ISO 时间戳迁移为规范 entry', () => {
    const entry = migrateLegacySessionEntry({
      id: 'e1',
      type: 'message',
      role: 'user',
      content: 'a',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
    expect(entry).toMatchObject({ kind: 'message', timestamp: Date.parse('2026-01-01T00:00:00.000Z') });
  });

  it('非法条目返回 null', () => {
    expect(migrateLegacySessionEntry({ id: 'x' })).toBeNull();
    expect(migrateLegacySessionEntry(null)).toBeNull();
  });
});
