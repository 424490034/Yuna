import { clearConflictHistoriesForTests, getConflictHistory } from './ideConflictHistoryCore';
import type { ConflictBlock } from './ideConflictDetectCore';

// info 构造冲突块（默认 ours/theirs 各一行）
function makeBlock(overrides: Partial<ConflictBlock> = {}): ConflictBlock {
  return {
    startLine: 10,
    separatorLine: 12,
    endLine: 14,
    oursLines: ['o'],
    theirsLines: ['t'],
    ...overrides,
  };
}

describe('getConflictHistory', () => {
  beforeEach(() => {
    clearConflictHistoriesForTests();
  });

  it('不同块分配自增 id 并按序登记', () => {
    const history = getConflictHistory('t1');
    const entries = history.register('/a.ts', [makeBlock({ startLine: 10 }), makeBlock({ startLine: 30 })]);
    expect(entries.map((entry) => entry.id)).toEqual([1, 2]);
    expect(entries.map((entry) => entry.startLine)).toEqual([10, 30]);
    expect(entries.every((entry) => entry.absolutePath === '/a.ts')).toBe(true);
  });

  it('同 path+startLine 重复登记复用 id 并刷新记录体', () => {
    const history = getConflictHistory('t1');
    const first = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['old'] })]);
    const second = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['new'] })]);
    expect(second[0].id).toBe(first[0].id);
    expect(history.get(first[0].id)?.oursLines).toEqual(['new']);
    expect(history.entries()).toHaveLength(1);
  });

  it('按 threadId 隔离', () => {
    const a = getConflictHistory('t1');
    const b = getConflictHistory('t2');
    const entryA = a.register('/a.ts', [makeBlock({ startLine: 10 })]);
    const entryB = b.register('/a.ts', [makeBlock({ startLine: 10 })]);
    // info 不同会话各自从 1 起编号，互不影响
    expect(entryA[0].id).toBe(1);
    expect(entryB[0].id).toBe(1);
    expect(a.entries()).toHaveLength(1);
    expect(b.entries()).toHaveLength(1);
  });

  it('invalidate / invalidatePath / clear 清理登记', () => {
    const history = getConflictHistory('t1');
    const [e1, e2] = history.register('/a.ts', [makeBlock({ startLine: 10 }), makeBlock({ startLine: 30 })]);
    expect(history.invalidate(e1.id)).toBe(true);
    expect(history.get(e1.id)).toBeUndefined();
    history.invalidatePath('/a.ts');
    expect(history.get(e2.id)).toBeUndefined();
    history.register('/b.ts', [makeBlock({ startLine: 5 })]);
    history.clear();
    expect(history.entries()).toHaveLength(0);
  });
});
