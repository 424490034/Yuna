/**
 * knex 查询计划纯逻辑测试
 *
 * 覆盖：最后一页跳过 count 的总数推导、越界页码仍需 count、索引语句幂等与转义。
 */

import {
  buildCreateIndexStatement,
  canDeriveTotalFromPage,
  deriveTotalFromPage,
  quoteSqliteIdentifier,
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
});
