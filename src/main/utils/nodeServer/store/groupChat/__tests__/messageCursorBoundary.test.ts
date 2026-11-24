/**
 * @jest-environment node
 */
// info 群聊消息游标边界测试 — 验证同一 createdAt 下多条消息翻页不重复、不遗漏

import { describe, expect, it } from '@jest/globals';
import {
  buildKeysetWhereGroups,
  sliceKeysetPage,
  type KeysetWhereGroup,
} from '../../../../sqlite3/sqliteKnexCore';

// info 测试消息行（模拟按 createdAt/id 倒序返回）
interface CursorRow {
  // info 自增主键
  id: number;
  // info 创建时间
  createdAt: number;
}

// info 判断单行是否命中游标条件（组间 OR、组内 AND）
function matchesGroups(row: CursorRow, groups: KeysetWhereGroup[]): boolean {
  const record = row as unknown as Record<string, number>;
  return groups.some((group) =>
    group.conditions.every((condition) => {
      const value = record[condition.column];
      const cursorValue = condition.value;
      if (typeof cursorValue !== 'number') return false;
      if (condition.operator === '=') return value === cursorValue;
      if (condition.operator === '>') return value > cursorValue;
      return value < cursorValue;
    }),
  );
}

describe('群聊消息游标边界', () => {
  // info 三条消息共享同一 createdAt，仅 id 不同
  const rows: CursorRow[] = [
    { id: 3, createdAt: 100 },
    { id: 2, createdAt: 100 },
    { id: 1, createdAt: 100 },
  ];

  it('首页取两条后下一页游标为末行 (createdAt, id)', () => {
    const firstPage = sliceKeysetPage({
      rows,
      pageSize: 2,
      columns: ['createdAt', 'id'],
    });
    expect(firstPage.list.map((row) => row.id)).toEqual([3, 2]);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toEqual([100, 2]);
  });

  it('使用末行游标翻页不会重复也不会遗漏同时间戳消息', () => {
    const groups = buildKeysetWhereGroups({
      columns: ['createdAt', 'id'],
      values: [100, 2],
      direction: 'desc',
    });
    const remaining = rows.filter((row) => matchesGroups(row, groups));
    expect(remaining.map((row) => row.id)).toEqual([1]);
  });

  it('仅按 createdAt 比较会漏掉同时间戳消息（旧逻辑缺陷）', () => {
    const legacyRemaining = rows.filter((row) => row.createdAt < 100);
    expect(legacyRemaining).toHaveLength(0);
  });
});
