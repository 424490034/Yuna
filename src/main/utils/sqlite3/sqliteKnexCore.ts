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
