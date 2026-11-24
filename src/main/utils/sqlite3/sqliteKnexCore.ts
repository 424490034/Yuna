/**
 * sqliteKnexCore — knex 查询计划的纯逻辑核心
 *
 * 口径：
 * - 最后一页（本页条数小于 pageSize）无需再跑 count 查询，可直接由偏移推导 total；
 * - 页内为空的首页 total 为 0，非首页必须走 count 才能知道真实总数；
 * - 索引创建语句统一做标识符转义并使用 IF NOT EXISTS，保证迁移幂等。
 */

// 索引定义（建表/补索引共用）
export interface KnexIndexDefinition {
  // 索引名
  name: string;
  // 索引列（按顺序）
  columns: string[];
  // 是否唯一索引
  unique?: boolean;
}

// 分页总数推导入参
export interface DeriveTotalInput {
  // 当前页实际返回条数
  rowCount: number;
  // 当前页码（从 1 开始）
  page: number;
  // 每页条数
  pageSize: number;
}

/**
 * 转义 SQLite 标识符（内部固定表/列名，防御性替换双引号）
 *
 * @param identifier 标识符
 * @returns 双引号包裹的标识符
 */
export function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * 构造 CREATE INDEX 语句（幂等）
 *
 * @param table 表名
 * @param index 索引定义
 * @returns 建索引 SQL
 */
export function buildCreateIndexStatement(table: string, index: KnexIndexDefinition): string {
  const columns = index.columns.map(quoteSqliteIdentifier).join(', ');
  const unique = index.unique ? 'UNIQUE ' : '';
  return `CREATE ${unique}INDEX IF NOT EXISTS ${quoteSqliteIdentifier(index.name)} ON ${quoteSqliteIdentifier(table)} (${columns})`;
}

/**
 * 判断是否可跳过 count 查询
 *
 * 本页条数小于 pageSize 说明已无下一页，可直接推导总数；
 * 首页为空时总数为 0；非首页为空说明页码越界，真实总数仍需 count。
 *
 * @param input 分页入参
 * @returns 是否可推导
 */
export function canDeriveTotalFromPage(input: DeriveTotalInput): boolean {
  if (input.rowCount === 0) {
    return input.page <= 1;
  }
  return input.rowCount < input.pageSize;
}

/**
 * 由当前页推导总数
 *
 * @param input 分页入参
 * @returns 推导总数
 */
export function deriveTotalFromPage(input: DeriveTotalInput): number {
  const offset = Math.max(0, (input.page - 1) * input.pageSize);
  return offset + input.rowCount;
}

// 游标值：排序列必须非空，建议最后一列使用唯一 id 兜底保证稳定
export type ScalarCursorValue = string | number;

// 游标单条件
export interface KeysetCondition {
  // 排序列名（列名由内部常量传入，禁止外部拼接）
  column: string;
  // 比较运算符
  operator: '>' | '<' | '=';
  // 比较值
  value: ScalarCursorValue;
}

// 游标条件组：组内 AND，组间 OR（等价于多列字典序比较）
export interface KeysetWhereGroup {
  // 该组内的 AND 条件
  conditions: KeysetCondition[];
}

// 游标条件构造入参
export interface BuildKeysetWhereInput {
  // 游标列（按排序优先级，最后一列建议唯一 id）
  columns: string[];
  // 游标值（与 columns 顺序一致）
  values: ScalarCursorValue[];
  // 排序方向
  direction: 'asc' | 'desc';
}

// 游标页切片入参
export interface KeysetPageSliceInput<T> {
  // 已按游标排序且多取一条的原始行
  rows: T[];
  // 每页条数
  pageSize: number;
  // 游标列（与查询排序列一致）
  columns: string[];
}

// 游标页切片结果
export interface KeysetPageSlice<T> {
  // 当前页数据
  list: T[];
  // 下一页游标；无更多数据时为 null
  nextCursor: ScalarCursorValue[] | null;
  // 是否还有下一页
  hasMore: boolean;
}

/**
 * 构造 keyset 游标条件组
 *
 * 单列为直接比较，多列展开为字典序比较：
 * asc 下为 (c1 > v1) OR (c1 = v1 AND c2 > v2) …；
 * desc 下比较符取反。游标列与值必须一一对应且均为非空标量。
 *
 * @param input 游标构造入参
 * @returns 条件组列表（组内 AND，组间 OR）
 */
export function buildKeysetWhereGroups(
  input: BuildKeysetWhereInput,
): KeysetWhereGroup[] {
  const { columns, values, direction } = input;
  if (columns.length === 0) {
    throw new Error('keyset 游标列不能为空');
  }
  if (columns.length !== values.length) {
    throw new Error('keyset 游标列与游标值数量不一致');
  }
  // info asc 取大于、desc 取小于，保证只向游标之后的方向翻页
  const comparator: '>' | '<' = direction === 'asc' ? '>' : '<';
  const groups: KeysetWhereGroup[] = [];
  for (let index = 0; index < columns.length; index++) {
    const conditions: KeysetCondition[] = [];
    // info 前序列全部等值，当前列取严格比较，避免重复或漏行
    for (let prefix = 0; prefix < index; prefix++) {
      conditions.push({
        column: columns[prefix],
        operator: '=',
        value: values[prefix],
      });
    }
    conditions.push({
      column: columns[index],
      operator: comparator,
      value: values[index],
    });
    groups.push({ conditions });
  }
  return groups;
}

/**
 * 判断是否还有下一页
 *
 * 查询时多取一条：取到 pageSize + 1 条说明还有下一页。
 *
 * @param input 判定入参
 * @returns 是否还有下一页
 */
export function resolveKeysetHasMore(input: {
  // 实际取回条数（含多取的一条）
  fetchedCount: number;
  // 每页条数
  pageSize: number;
}): boolean {
  return input.fetchedCount > input.pageSize;
}

/**
 * 读取行上的游标列值
 *
 * @param row 数据行
 * @param column 列名
 * @returns 游标值
 */
function readCursorValue<T>(row: T, column: string): ScalarCursorValue {
  const value = (row as unknown as Record<string, unknown>)[column];
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  throw new Error(`keyset 游标列 ${column} 的值不是字符串或数字`);
}

/**
 * 裁剪游标页并生成下一页游标
 *
 * @param input 切片入参
 * @returns 当前页数据、下一页游标、是否还有下一页
 */
export function sliceKeysetPage<T>(
  input: KeysetPageSliceInput<T>,
): KeysetPageSlice<T> {
  const pageSize = Math.floor(input.pageSize);
  if (!Number.isFinite(pageSize) || pageSize <= 0) {
    throw new Error('keyset 每页条数必须大于 0');
  }
  const hasMore = resolveKeysetHasMore({
    fetchedCount: input.rows.length,
    pageSize,
  });
  const list = input.rows.slice(0, pageSize);
  if (!hasMore || list.length === 0) {
    return { list, nextCursor: null, hasMore };
  }
  const lastRow = list[list.length - 1];
  const nextCursor = input.columns.map((column) =>
    readCursorValue(lastRow, column),
  );
  return { list, nextCursor, hasMore };
}
