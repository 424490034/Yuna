/**
 * @jest-environment node
 */
// info 知识查询稳定游标分页单测：确定性排序、键集游标无重复/漏项、非法游标兜底
import {
  KnowledgeCursorError,
  decodeKnowledgeCursor,
  encodeKnowledgeCursor,
  paginateKnowledgeByCursor,
} from '../knowledgeCursorPage';

// info 测试用分页条目
interface Row {
  id: string;
  rank: number;
}

// info 游标主键为 rank（存在重复值），id 作为确定性 tie-breaker
const keyOf = (row: Row) => ({ primary: row.rank, id: row.id });

// info 构造测试行
const makeRows = (): Row[] => [
  { id: 'b', rank: 2 },
  { id: 'a', rank: 1 },
  { id: 'd', rank: 2 },
  { id: 'c', rank: 2 },
  { id: 'e', rank: 3 },
];

describe('paginateKnowledgeByCursor', () => {
  it('按主键与 id 确定性排序，重复主键不丢项', () => {
    const page = paginateKnowledgeByCursor(makeRows(), { limit: 10, keyOf });
    expect(page.items.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('逐页翻页无重复无漏项', () => {
    const all = paginateKnowledgeByCursor(makeRows(), { limit: 2, keyOf });
    expect(all.items.map((row) => row.id)).toEqual(['a', 'b']);
    expect(all.hasMore).toBe(true);
    expect(all.nextCursor).not.toBeNull();

    const second = paginateKnowledgeByCursor(makeRows(), {
      limit: 2,
      keyOf,
      cursor: all.nextCursor ?? undefined,
    });
    expect(second.items.map((row) => row.id)).toEqual(['c', 'd']);

    const third = paginateKnowledgeByCursor(makeRows(), {
      limit: 2,
      keyOf,
      cursor: second.nextCursor ?? undefined,
    });
    expect(third.items.map((row) => row.id)).toEqual(['e']);
    expect(third.hasMore).toBe(false);
    expect(third.nextCursor).toBeNull();

    const visited = [
      ...all.items.map((row) => row.id),
      ...second.items.map((row) => row.id),
      ...third.items.map((row) => row.id),
    ];
    expect(visited).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(new Set(visited).size).toBe(visited.length);
  });

  it('游标指向末项时返回空页且不再下发游标', () => {
    const first = paginateKnowledgeByCursor(makeRows(), { limit: 5, keyOf });
    expect(first.nextCursor).toBeNull();

    const cursor = encodeKnowledgeCursor({ primary: 3, id: 'e' });
    const next = paginateKnowledgeByCursor(makeRows(), { limit: 5, keyOf, cursor });
    expect(next.items).toEqual([]);
    expect(next.hasMore).toBe(false);
    expect(next.nextCursor).toBeNull();
  });

  it('limit 非法值下限收敛为 1，避免空转', () => {
    const page = paginateKnowledgeByCursor(makeRows(), { limit: 0, keyOf });
    expect(page.items.map((row) => row.id)).toEqual(['a']);
    expect(page.hasMore).toBe(true);
  });

  it('非法游标抛出 KnowledgeCursorError', () => {
    expect(() =>
      paginateKnowledgeByCursor(makeRows(), { limit: 2, keyOf, cursor: 'not-a-cursor' }),
    ).toThrow(KnowledgeCursorError);
  });

  it('空游标按首页处理', () => {
    const page = paginateKnowledgeByCursor(makeRows(), { limit: 2, keyOf, cursor: '' });
    expect(page.items.map((row) => row.id)).toEqual(['a', 'b']);
  });
});

describe('encodeKnowledgeCursor / decodeKnowledgeCursor', () => {
  it('编解码保持主键类型', () => {
    const decoded = decodeKnowledgeCursor(encodeKnowledgeCursor({ primary: 42, id: 'x' }));
    expect(decoded).toEqual({ primary: 42, id: 'x' });
  });

  it('字符串主键按字典序比较', () => {
    const rows = [
      { id: '2', rank: 'b' },
      { id: '1', rank: 'a' },
    ];
    const page = paginateKnowledgeByCursor(rows, {
      limit: 1,
      keyOf: (row) => ({ primary: row.rank, id: row.id }),
    });
    expect(page.items.map((row) => row.id)).toEqual(['1']);
  });

  it('缺少版本或字段的游标被拒绝', () => {
    const bad = Buffer.from(JSON.stringify({ primary: 1 }), 'utf-8').toString('base64url');
    expect(() => decodeKnowledgeCursor(bad)).toThrow(KnowledgeCursorError);
  });
});
