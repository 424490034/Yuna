/**
 * knex 查询计划纯逻辑测试
 *
 * 覆盖：最后一页跳过 count 的总数推导、越界页码仍需 count、索引语句幂等与转义。
 */

import {
  buildCreateIndexStatement,
  buildKeysetWhereGroups,
  canDeriveTotalFromPage,
  deriveTotalFromPage,
  quoteSqliteIdentifier,
  resolveKeysetHasMore,
  sliceKeysetPage,
  type DeriveTotalInput,
} from '../sqliteKnexCore';

/** 构造分页入参 */
function totalInput(partial: Partial<DeriveTotalInput>): DeriveTotalInput {
  return { rowCount: 0, page: 1, pageSize: 20, ...partial };
}

describe('canDeriveTotalFromPage', () => {
  it('末页（条数小于 pageSize）可跳过 count', () => {
    expect(canDeriveTotalFromPage(totalInput({ rowCount: 7, page: 3, pageSize: 20 }))).toBe(true);
  });

  it('满页仍需 count 以确认是否还有下一页', () => {
    expect(canDeriveTotalFromPage(totalInput({ rowCount: 20, page: 1, pageSize: 20 }))).toBe(false);
  });

  it('首页为空总数确定为 0', () => {
    expect(canDeriveTotalFromPage(totalInput({ rowCount: 0, page: 1 }))).toBe(true);
    expect(deriveTotalFromPage(totalInput({ rowCount: 0, page: 1 }))).toBe(0);
  });

  it('非首页为空说明页码越界，仍需 count', () => {
    expect(canDeriveTotalFromPage(totalInput({ rowCount: 0, page: 2 }))).toBe(false);
  });
});

describe('deriveTotalFromPage', () => {
  it('按偏移加当前页条数推导总数', () => {
    expect(deriveTotalFromPage(totalInput({ rowCount: 7, page: 3, pageSize: 20 }))).toBe(47);
  });

  it('非法页码回退为 0 偏移', () => {
    expect(deriveTotalFromPage(totalInput({ rowCount: 5, page: 0, pageSize: 20 }))).toBe(5);
  });
});

describe('buildCreateIndexStatement', () => {
  it('生成幂等普通索引语句并转义标识符', () => {
    const sql = buildCreateIndexStatement('video"task', {
      name: 'idx"task_status',
      columns: ['status', 'createTime'],
    });
    expect(sql).toBe(
      'CREATE INDEX IF NOT EXISTS "idx""task_status" ON "video""task" ("status", "createTime")',
    );
  });

  it('唯一索引带 UNIQUE 关键字', () => {
    const sql = buildCreateIndexStatement('skill', {
      name: 'idx_skill_id',
      columns: ['skillId'],
      unique: true,
    });
    expect(sql).toBe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_skill_id" ON "skill" ("skillId")');
  });

  it('标识符转义替换双引号', () => {
    expect(quoteSqliteIdentifier('a"b')).toBe('"a""b"');
  });

  it('同一索引重复生成语句完全一致，保证迁移幂等', () => {
    const index = { name: 'idx_task_create_time', columns: ['createTime'] };
    const first = buildCreateIndexStatement('scheduler_task', index);
    const second = buildCreateIndexStatement('scheduler_task', index);
    expect(first).toBe(second);
    expect(first).toContain('IF NOT EXISTS');
  });
});

describe('buildKeysetWhereGroups', () => {
  it('单列 asc 只生成大于游标的严格条件', () => {
    expect(
      buildKeysetWhereGroups({
        columns: ['createdAt'],
        values: [100],
        direction: 'asc',
      }),
    ).toEqual([
      { conditions: [{ column: 'createdAt', operator: '>', value: 100 }] },
    ]);
  });

  it('多列 desc 展开为字典序比较：首列小于或首列等值且次列小于', () => {
    expect(
      buildKeysetWhereGroups({
        columns: ['createdAt', 'id'],
        values: [100, 5],
        direction: 'desc',
      }),
    ).toEqual([
      { conditions: [{ column: 'createdAt', operator: '<', value: 100 }] },
      {
        conditions: [
          { column: 'createdAt', operator: '=', value: 100 },
          { column: 'id', operator: '<', value: 5 },
        ],
      },
    ]);
  });

  it('多列 asc 中间列使用等值、末列使用严格比较', () => {
    expect(
      buildKeysetWhereGroups({
        columns: ['roomId', 'createdAt', 'id'],
        values: ['room-1', 100, 5],
        direction: 'asc',
      }),
    ).toEqual([
      { conditions: [{ column: 'roomId', operator: '>', value: 'room-1' }] },
      {
        conditions: [
          { column: 'roomId', operator: '=', value: 'room-1' },
          { column: 'createdAt', operator: '>', value: 100 },
        ],
      },
      {
        conditions: [
          { column: 'roomId', operator: '=', value: 'room-1' },
          { column: 'createdAt', operator: '=', value: 100 },
          { column: 'id', operator: '>', value: 5 },
        ],
      },
    ]);
  });

  it('游标列为空时拒绝构造，防止退化为全表扫描', () => {
    expect(() =>
      buildKeysetWhereGroups({ columns: [], values: [], direction: 'asc' }),
    ).toThrow('keyset 游标列不能为空');
  });

  it('游标列与值数量不一致时报错', () => {
    expect(() =>
      buildKeysetWhereGroups({
        columns: ['createdAt', 'id'],
        values: [100],
        direction: 'desc',
      }),
    ).toThrow('keyset 游标列与游标值数量不一致');
  });
});

describe('resolveKeysetHasMore', () => {
  it('多取一条时判定仍有下一页', () => {
    expect(resolveKeysetHasMore({ fetchedCount: 21, pageSize: 20 })).toBe(true);
  });

  it('恰好取满一页时判定没有下一页', () => {
    expect(resolveKeysetHasMore({ fetchedCount: 20, pageSize: 20 })).toBe(false);
  });

  it('不足一页或空页时判定没有下一页', () => {
    expect(resolveKeysetHasMore({ fetchedCount: 7, pageSize: 20 })).toBe(false);
    expect(resolveKeysetHasMore({ fetchedCount: 0, pageSize: 20 })).toBe(false);
  });
});

describe('sliceKeysetPage', () => {
  // 构造按 createdTime/id 排序的测试行
  const rows = [
    { id: 9, createdAt: 300 },
    { id: 8, createdAt: 200 },
    { id: 7, createdAt: 100 },
  ];

  it('多取一条时裁剪到 pageSize 并给出下一页游标', () => {
    const result = sliceKeysetPage({
      rows,
      pageSize: 2,
      columns: ['createdAt', 'id'],
    });
    expect(result.list).toEqual([rows[0], rows[1]]);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toEqual([200, 8]);
  });

  it('恰好一页时给出空游标，避免多发一次空请求', () => {
    const result = sliceKeysetPage({
      rows: rows.slice(0, 2),
      pageSize: 2,
      columns: ['createdAt', 'id'],
    });
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('空页时返回空列表且无游标', () => {
    const result = sliceKeysetPage({
      rows: [],
      pageSize: 20,
      columns: ['createdAt', 'id'],
    });
    expect(result.list).toEqual([]);
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('非法每页条数直接报错', () => {
    expect(() =>
      sliceKeysetPage({ rows, pageSize: 0, columns: ['createdAt', 'id'] }),
    ).toThrow('keyset 每页条数必须大于 0');
  });

  it('游标列值非字符串/数字时拒绝生成游标', () => {
    expect(() =>
      sliceKeysetPage({
        rows: [
          { id: 9, createdAt: null },
          { id: 8, createdAt: 200 },
        ],
        pageSize: 1,
        columns: ['createdAt', 'id'],
      }),
    ).toThrow('keyset 游标列 createdAt 的值不是字符串或数字');
  });
});
