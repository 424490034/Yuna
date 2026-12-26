import knex, { Knex } from 'knex';
import path from 'path';
import { DATABASE_PATH } from '../../config/folderAssets';
import { StoreStorageKey } from '../../consts';
import { PageTypeProps } from '../nodeServer/types';
import { isDevelopment } from '../../config/config';
import { logError } from '../logger';
import {
  buildCreateIndexStatement,
  buildKeysetWhereGroups,
  canDeriveTotalFromPage,
  deriveTotalFromPage,
  sliceKeysetPage,
  type KeysetWhereGroup,
  type KnexIndexDefinition,
  type ScalarCursorValue,
} from './sqliteKnexCore';
import { createSqliteAfterCreate } from './sqliteConnectionPragmas';
import { initializeKnexSchema } from './knexSchemaInit';
import { sqliteFileIdentity } from './sqliteSchemaCore';

const dbBaseName = isDevelopment ? 'dev_database.sqlite' : 'database.sqlite';

// info 主库 schema 版本：结构变更时递增，未递增则沿用上次已应用的迁移
// info v2：补齐知识库挂载、回写任务/候选与知识项版本表
const DATABASE_SCHEMA_VERSION = 2;

type KnexCloseProps = {
  onOk?: () => void;
  onError?: () => void;
};

export type KnexCreateProps = {
  name: StoreStorageKey | string;
  callback: (table: knex.Knex.CreateTableBuilder) => void;
  columns?: ColumnDefinition[];
  // info 需要删除的列名列表（仅对已存在的表生效，列不存在时自动跳过）
  dropColumns?: string[];
  // info 需要保证存在的索引（新表与存量表都会补齐，幂等）
  indexes?: KnexIndexDefinition[];
};

export type { KnexIndexDefinition } from './sqliteKnexCore';

export type KnexInsertProps<T> = {
  data: T | T[];
  name: StoreStorageKey | string;
  // info 冲突列名：当插入冲突时使用 IGNORE 策略（适用于唯一/主键约束）
  onConflict?: string;
};

export type KnexQueryProps = PageTypeProps & {
  name: StoreStorageKey | string;
  select?: string[] | string;
  where?: (string | number | boolean | (string | number)[])[];
  andWhere?: (string | number | boolean | (string | number)[])[][];
  join?: ([string, string, string] | [string, () => void])[];
  leftJoin?: ([string, string, string] | [string, () => void])[];
  orderBy?: string[];
};

export type KnexQueryReturn<T> = PageTypeProps & {
  total: number;
  list: T[];
};

export type { ScalarCursorValue } from './sqliteKnexCore';

// info 游标分页入参（可选能力，不改变既有 page 分页语义）
export type KnexCursorQueryProps = Omit<
  KnexQueryProps,
  'page' | 'pageSize' | 'orderBy'
> & {
  // info 排序列（按优先级，最后一列建议唯一 id 兜底）
  cursorColumns: string[];
  // info 当前游标；缺省表示首页
  cursor?: ScalarCursorValue[];
  // info 排序方向，默认倒序
  direction?: 'asc' | 'desc';
  // info 每页条数，默认 20
  pageSize?: number;
};

// info 游标分页返回结构（不查总数，按需继续翻页）
export type KnexCursorQueryReturn<T> = {
  // info 当前页数据
  list: T[];
  // info 下一页游标；无更多数据时为 null
  nextCursor: ScalarCursorValue[] | null;
  // info 是否还有下一页
  hasMore: boolean;
  // info 本页条数上限
  pageSize: number;
};

export type KnexUpdateProps<T> = {
  name: StoreStorageKey | string;
  data: T;
  id?: number | string;
  where?: (string | number | boolean | (string | number)[])[];
};

export type KnexDeleteProps = {
  name: StoreStorageKey | string;
  id?: number;
  where?: (string | number | boolean)[];
  andWhere?: (string | number | boolean | (string | number)[])[][];
};

export type KnexTransactionHandler<T> = (trx: Knex.Transaction) => Promise<T>;

type ColumnDefinition = {
  name: StoreStorageKey | string;
  definition: (table: Knex.TableBuilder) => void;
  columnName: string;
  type?: string; // 可选，用于比较列的类型
  length?: number; // 可选，用于比较字符串类型的长度
  nullable?: boolean; // 是否允许为 NULL
};

type AddColumnsVerify = {
  name: StoreStorageKey | string;
  columns: ColumnDefinition[];
};

type UpdateColumnsProps = {
  name: StoreStorageKey | string;
  column: ColumnDefinition;
};

export type GetByIdQueryProps = {
  name: StoreStorageKey | string;
  id?: number | string;
  join?: ([string, string, string] | [string, () => void])[];
  leftJoin?: ([string, string, string] | [string, () => void])[];
  where?: (string | number | boolean | (string | number)[])[];
  select?: string[] | string;
};

export type IncrementOrDecrementProps = {
  whereBetween?: (string | (string | number)[])[];
  name: StoreStorageKey | string;
  sort: (string | number)[];
};

export type MaxQueryProps = {
  name: StoreStorageKey | string;
  max: string;
  maxKey: string;
};

export type MinQueryProps = {
  name: StoreStorageKey | string;
  min: string;
  minKey: string;
};

class DatabaseService {
  private db: Knex | null = null;
  private functions: Array<() => void> = []; // 用来存储注册的函数
  private logicsFunctions: Array<() => void> = [];
  // info 已连接后注册任务的串行补执行链（防止并发重复建表）
  private lateChain: Promise<void> = Promise.resolve();

  // info 注册函数
  register(fn: () => void): void {
    this.functions.push(fn);
    // info DB 已连接后注册的建表任务需立即补执行：延迟导入的 store 晚于 connect 注册，否则对应表永不创建
    if (this.db) {
      this.lateChain = this.lateChain.then(async () => {
        try {
          await fn();
        } catch (error) {
          logError(error, '[knex] 连接后注册的建表任务补执行失败');
        }
      });
    }
  }

  isConnected(): boolean {
    return this.db !== null;
  }

  // info 批量调用所有已注册的函数
  async invokeAll() {
    // info 快照长度：循环期间新注册的任务由 register 的补执行链负责，避免双重执行
    const total = this.functions.length;
    for (let index = 0; index < total; index++) {
      const func = this.functions[index];
      await func();
    }

    this.logicsFunctions.forEach((fn) => fn());
  }

  // info 注册函数
  logicsRegister(fn: () => void): void {
    this.logicsFunctions.push(fn);
  }

  // info 批量调用所有已注册的函数
  logicsInvokeAll(): void {
    this.logicsFunctions.forEach((fn) => fn());
  }

  // 连接数据库
  async connect(dbPath = dbBaseName, callback?: () => void): Promise<void> {
    if (this.db) {
      return;
    }
    const filename = path.join(DATABASE_PATH, dbPath);
    // info 文件被替换时重建一次连接，避免把新库当旧库继续使用
    for (let attempt = 0; attempt < 2; attempt++) {
      // info 每轮打开前记录文件身份，用于识别初始化期间库被替换
      const identity = sqliteFileIdentity(filename);
      const connection = await knex({
        client: 'better-sqlite3',
        connection: { filename },
        useNullAsDefault: true, // SQLite 特性
        // info 逐连接应用 WAL/NORMAL/busy_timeout/外键，避免多连接下仅单连接生效
        pool: {
          afterCreate: createSqliteAfterCreate(),
        },
      });
      this.db = connection;
      const outcome = await initializeKnexSchema({
        db: connection,
        version: DATABASE_SCHEMA_VERSION,
        apply: () => this.invokeAll(),
        dbPath: filename,
        identity,
      });
      if (outcome !== 'replaced') {
        callback?.();
        return;
      }
      await connection.destroy();
      this.db = null;
    }
    throw new Error(`SQLite 数据库文件在初始化期间被替换: ${filename}`);
  }

  // 关闭数据库连接
  close({ onOk, onError }: KnexCloseProps = {}): void {
    if (this.db) {
      this.db
        .destroy()
        .then(() => {
          onOk?.();
        })
        .catch(() => {
          onError?.();
        });
      this.db = null;
    }
  }

  // info 检查列是否需要更新，比较类型、长度、是否允许 NULL 等
  private checkColumnNeedsUpdate(
    column: ColumnDefinition,
    columnInfo: knex.Knex.ColumnInfo,
  ): boolean {
    // info 检查类型
    const typeMismatch = column.type && columnInfo.type !== column.type;

    // info 检查长度 (仅针对 string 类型)
    const lengthMismatch =
      column.length && columnInfo.maxLength !== column.length;

    // info 检查是否允许 NULL
    const nullableMismatch = column.nullable !== (columnInfo.nullable === true);

    // info 任何一个不匹配都需要更新
    return typeMismatch || lengthMismatch || nullableMismatch;
  }
  // info 检查表中已有的列是否与传入的列定义一致，不一致则更新列
  // note SQLite 不支持 ALTER TABLE MODIFY COLUMN，列已存在时只能跳过
  private async updateColumns({
    name,
    column,
  }: UpdateColumnsProps): Promise<void> {
    if (!this.db) {
      return;
    }

    // info 列已存在则跳过，避免 duplicate column name 错误
    const hasColumn = await this.db.schema.hasColumn(name, column.columnName);
    if (hasColumn) {
      return;
    }

    await this.db.schema.alterTable(name, (table) => {
      column.definition(table);
    });
  }

  // info 删除表中已存在的列（列不存在时自动跳过）
  // note 依赖 SQLite 3.35.0+ 的 ALTER TABLE DROP COLUMN 能力
  private async dropColumnsIfExists({
    name,
    columns,
  }: {
    name: StoreStorageKey | string;
    columns: string[];
  }): Promise<void> {
    if (!this.db) {
      return;
    }

    // info 检查表是否存在
    const tableExists = await this.db.schema.hasTable(name);
    if (!tableExists) {
      return;
    }

    // info 逐列检查并删除，列不存在时跳过
    for (const columnName of columns) {
      const hasColumn = await this.db.schema.hasColumn(name, columnName);

      if (hasColumn) {
        await this.db.schema.alterTable(name, (table) => {
          table.dropColumn(columnName);
        });
      }
    }
  }
  // info 额外表头检查
  private async addColumnsIfNotExists({
    name,
    columns,
  }: AddColumnsVerify): Promise<void> {
    if (!this.db) {
      return;
    }
    // info 检查表是否存在
    const tableExists = await this.db.schema.hasTable(name);
    if (!tableExists) {
      return;
    }

    // info 遍历列定义并添加不存在的列
    for (const column of columns) {
      const hasColumn = await this.db.schema.hasColumn(name, column.columnName);

      if (!hasColumn) {
        await this.db.schema.alterTable(name, (table) => {
          column.definition(table);
        });
      } else {
        const columnInfo = await this.db(name).columnInfo(column.columnName);

        const needsUpdate = this.checkColumnNeedsUpdate(column, columnInfo);

        if (needsUpdate) {
          await this.updateColumns({
            name,
            column,
          });
        }
      }
    }
  }

  // info 检查表是否存在
  public async isHaveTable(name: StoreStorageKey | string): Promise<boolean> {
    if (!this.db) {
      return false;
    }

    const tableExists = await this.db.schema.hasTable(name);

    return tableExists;
  }

  // info 为表补齐索引（CREATE INDEX IF NOT EXISTS，保证存量库与新库一致）
  private async ensureIndexes({
    name,
    indexes,
  }: {
    name: StoreStorageKey | string;
    indexes: KnexIndexDefinition[];
  }): Promise<void> {
    if (!this.db || indexes.length === 0) {
      return;
    }

    for (const index of indexes) {
      await this.db.raw(buildCreateIndexStatement(name, index));
    }
  }

  // info 创建表
  public async create({
    name,
    callback,
    columns,
    dropColumns,
    indexes,
  }: KnexCreateProps): Promise<void> {
    if (!this.db) {
      await this.connect('database.sqlite', async () => {
        await this.create({
          name,
          callback,
          columns,
          dropColumns,
          indexes,
        });
      });

      return;
    }

    const isHaveTable = await this.isHaveTable(name);
    // info 表不存在则创建表
    if (!isHaveTable) {
      await this.db?.schema.createTable(name, callback);
    } else {
      // info 表已存在则检查是否需要新增字段
      if (columns?.length) {
        await this.addColumnsIfNotExists({
          name,
          columns,
        });
      }

      // info 表已存在则检查是否需要删除字段
      if (dropColumns?.length) {
        await this.dropColumnsIfExists({
          name,
          columns: dropColumns,
        });
      }
    }

    // info 索引对新建表与存量表统一补齐（幂等）
    if (indexes?.length) {
      await this.ensureIndexes({ name, indexes });
    }
  }

  // info 执行数据库事务
  public async transaction<T>(handler: KnexTransactionHandler<T>): Promise<T> {
    if (!this.db) {
      throw new Error('数据库连接未初始化，无法执行事务');
    }

    return await this.db.transaction(handler);
  }

  // 插入用户
  public async insertSql<T>({
    data,
    name,
    onConflict,
  }: KnexInsertProps<T>): Promise<number[] | number | undefined> {
    if (!this.db) {
      throw new Error(`数据库连接未初始化，无法执行插入操作到表: ${name}`);
    }

    // info 检查数据是否为空数组，避免生成空查询
    if (Array.isArray(data) && data.length === 0) {
      return [];
    }

    let query = this.db(name).insert(data);
    if (onConflict) {
      query = query.onConflict(onConflict).ignore();
    }
    const id = await query;

    if (Array.isArray(data)) {
      return id;
    }
    return id[0];
  }

  private async getTotal({
    name,
    select = '*',
    where,
    andWhere,
    join,
    leftJoin,
    orderBy,
  }: KnexQueryProps): Promise<number> {
    if (!this.db) {
      throw 'not have database';
    }

    const db = this.db(name);

    if (join && Array.isArray(join)) {
      join.map((item) => {
        db.join(...(item as [string, string, string]));
      });
    }
    if (leftJoin && Array.isArray(leftJoin)) {
      leftJoin.map((item) => {
        db.leftJoin(...(item as [string, string, string]));
      });
    }
    if (select && Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }
    if (orderBy) {
      db.orderBy(...(orderBy as [string, string, string]));
    }
    // info 条件过滤统一走 modify，空条件自然退化为全表 count，避免重复分支
    const countRows = (await db.modify((queryBuilder) => {
      if (where) {
        queryBuilder.andWhere(
          ...(where as [string, string | number | boolean | (string | number)[]]),
        );
      }
      if (andWhere !== undefined) {
        andWhere.map((res) => {
          queryBuilder.andWhere(
            ...(res as [string, string | number | boolean | (string | number)[]]),
          );
        });
      }
    }).count({ count: '*' })) as Array<{ count: number | string }>;

    return Number(countRows?.[0]?.count ?? 0);
  }

  // info 查询列表
  public async getSql<T>(props: KnexQueryProps): Promise<KnexQueryReturn<T>> {
    const {
      name,
      select = '*',
      where,
      andWhere,
      page = 1,
      pageSize = 20,
      join,
      leftJoin,
      orderBy,
    } = props;
    if (!this.db) {
      throw 'not have database';
    }
    const offset = (+page - 1) * +pageSize;

    let users;
    const db = this.db(name);

    if (join && Array.isArray(join)) {
      join.map((item) => {
        db.join(...(item as [string, string, string]));
      });
    }
    if (leftJoin && Array.isArray(leftJoin)) {
      leftJoin.map((item) => {
        db.leftJoin(...(item as [string, string, string]));
      });
    }
    if (select && Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }
    if (orderBy) {
      db.orderBy(...(orderBy as [string, string, string]));
    }
    if (where || andWhere) {
      users = await db
        .modify((queryBuilder) => {
          if (where) {
            queryBuilder.andWhere(
              ...(where as [string, string | number | boolean | (string | number)[]]),
            );
          }
          if (andWhere !== undefined) {
            andWhere.map((res) => {
              queryBuilder.andWhere(
                ...(res as [string, string | number | boolean | (string | number)[]]),
              );
            });
          }
        })
        .limit(+pageSize)
        .offset(offset);
    } else {
      users = await db.limit(+pageSize).offset(offset);
    }

    // info 最后一页可直接由偏移推导总数，跳过重复 count 查询；仅满页或越界非首页才回查
    const rowCount = users.length;
    const pageNumber = +page;
    const pageSizeNumber = +pageSize;
    const total = canDeriveTotalFromPage({
      rowCount,
      page: pageNumber,
      pageSize: pageSizeNumber,
    })
      ? deriveTotalFromPage({
          rowCount,
          page: pageNumber,
          pageSize: pageSizeNumber,
        })
      : await this.getTotal(props);

    return {
      total,
      list: users as unknown as T[],
      page,
      pageSize,
    };
  }
  // info 应用 keyset 游标条件（组内 AND，组间 OR）
  private applyKeysetGroups(
    query: Knex.QueryBuilder,
    groups: KeysetWhereGroup[],
  ): void {
    query.where((outer) => {
      groups.forEach((group, index) => {
        const applyGroup = (builder: Knex.QueryBuilder) => {
          group.conditions.forEach((condition) => {
            builder.andWhere(
              condition.column,
              condition.operator,
              condition.value,
            );
          });
        };
        if (index === 0) {
          outer.where(applyGroup);
        } else {
          outer.orWhere(applyGroup);
        }
      });
    });
  }

  // info 游标分页查询 — 基于排序列做 keyset 定位，不执行 count、不做 offset 扫描
  public async getSqlByCursor<T>(
    props: KnexCursorQueryProps,
  ): Promise<KnexCursorQueryReturn<T>> {
    if (!this.db) {
      throw 'not have database';
    }

    const {
      name,
      select = '*',
      where,
      andWhere,
      join,
      leftJoin,
      cursorColumns,
      cursor,
      direction = 'desc',
      pageSize = 20,
    } = props;
    const normalizedPageSize = Math.floor(pageSize);
    if (!Number.isFinite(normalizedPageSize) || normalizedPageSize <= 0) {
      throw new Error('游标分页每页条数必须为正整数');
    }

    const db = this.db(name);

    join?.forEach((item) => {
      db.join(...(item as [string, string, string]));
    });
    leftJoin?.forEach((item) => {
      db.leftJoin(...(item as [string, string, string]));
    });

    if (Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }

    db.modify((queryBuilder) => {
      if (where) {
        queryBuilder.andWhere(
          ...(where as [string, string | number | boolean | (string | number)[]]),
        );
      }
      if (andWhere !== undefined) {
        andWhere.forEach((res) => {
          queryBuilder.andWhere(
            ...(res as [string, string | number | boolean | (string | number)[]]),
          );
        });
      }
    });

    // info 有游标时按字典序定位到游标之后，首页则不加条件
    if (cursor && cursor.length > 0) {
      this.applyKeysetGroups(
        db,
        buildKeysetWhereGroups({
          columns: cursorColumns,
          values: cursor,
          direction,
        }),
      );
    }

    // info 按游标列逐级排序，保证翻页稳定无重复
    cursorColumns.forEach((column) => {
      db.orderBy(column, direction);
    });

    // info 多取一条用于判定 hasMore，避免额外 count 查询
    const rows = (await db.limit(normalizedPageSize + 1)) as unknown as T[];
    const sliced = sliceKeysetPage({
      rows,
      pageSize: normalizedPageSize,
      columns: cursorColumns,
    });

    return {
      list: sliced.list,
      nextCursor: sliced.nextCursor,
      hasMore: sliced.hasMore,
      pageSize: normalizedPageSize,
    };
  }

  // 根据 ID 查询指定数据
  public async getById<T>({
    name,
    id,
    join,
    leftJoin,
    where,
    select = '*',
  }: GetByIdQueryProps): Promise<T | undefined> {
    if (!this.db) {
      return;
    }

    const db = this.db(name);
    if (join && Array.isArray(join)) {
      join.map((item) => {
        db.join(...(item as [string, string, string]));
      });
    }
    if (leftJoin && Array.isArray(leftJoin)) {
      leftJoin.map((item) => {
        db.leftJoin(...(item as [string, string, string]));
      });
    }
    if (select && Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }
    const result = await db
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean | (string | number)[]]),
          );
        } else {
          if (id) queryBuilder.andWhere({ id });
        }
      })
      .first(); // 返回第一条匹配的数据

    return result;
  }
  // 更新用户
  public async updateSql<T>({
    id,
    name,
    data,
    where,
  }: KnexUpdateProps<T>): Promise<boolean> {
    if (!this.db) {
      throw new Error(`数据库连接未初始化，无法执行更新操作到表: ${name}`);
    }

    const result = await this.db(name)
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean | (string | number)[]]),
          );
        } else {
          if (id) queryBuilder.andWhere({ id });
        }
      })
      .update(data);

    return result !== undefined;
  }

  // 删除用户
  public async deleteSql({
    id,
    name,
    where,
    andWhere,
  }: KnexDeleteProps): Promise<boolean> {
    const result = await this.db?.(name)
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean | (string | number)[]]),
          );
          if (andWhere !== undefined) {
            andWhere.map((res) => {
              queryBuilder.andWhere(
                ...(res as [string, string | number | boolean | (string | number)[]]),
              );
            });
          }
        } else {
          if (id) queryBuilder.andWhere({ id });
        }
      })
      .del();

    return result !== undefined;
  }
  // info 排序用函数 - 中间的排序值向前移动
  public async decrement({
    name,
    whereBetween,
    sort = [],
  }: IncrementOrDecrementProps) {
    if (!this.db) {
      return;
    }

    const db = this.db(name);

    if (whereBetween) {
      db.whereBetween(...(whereBetween as [string, readonly [string, string]]));
    }

    return await db.decrement(...(sort as [string, number]));
  }

  // info 排序用函数 - 中间的排序值向后移动
  public async increment({
    name,
    whereBetween,
    sort = [],
  }: IncrementOrDecrementProps) {
    if (!this.db) {
      return;
    }

    const db = this.db(name);

    if (whereBetween) {
      db.whereBetween(...(whereBetween as [string, readonly [string, string]]));
    }

    return await db.increment(...(sort as [string, number]));
  }

  // info 获取指定字段最大值
  public async maxSql({ name, max, maxKey }: MaxQueryProps) {
    if (!this.db) {
      return;
    }

    const db = this.db(name);

    const result = await db.max(max);
    return result[0][maxKey] || 0; // 如果没有数据则返回 0
  }

  // info 获取指定字段最大值
  public async minSql({ name, min, minKey }: MinQueryProps) {
    if (!this.db) {
      return;
    }

    const db = this.db(name);

    const result = await db.min(min);
    return result[0][minKey] || 0; // 如果没有数据则返回 0
  }

  // info 清空表
  public async truncateSql(name: StoreStorageKey | string) {
    return await this?.db?.(name).truncate();
  }
}

// 示例用法
// (async () => {
//   const dbService = new DatabaseService();

//   // 连接数据库并创建表
//   dbService.connect();
//   await dbService.createTable();

//   // 插入数据
//   const userId = await dbService.insertUser({
//     name: 'John Doe',
//     email: 'john@example.com',
//   });

//   // 查询所有用户
//   const users = await dbService.getUsers();
//   console.log('All users:', users);

//   // 更新用户
//   if (userId) {
//     await dbService.updateUser(userId, { email: 'john.doe@example.com' });
//   }

//   // 删除用户
//   if (userId) {
//     await dbService.deleteUser(userId);
//   }

//   // 关闭数据库
//   dbService.close();
// })();

export const KnexDatabase = new DatabaseService();
