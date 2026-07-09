import knex, { type Knex } from 'knex';
import path from 'path';
import { DATABASE_PATH } from '../../config/folderAssets';
import { isDevelopment } from '../../config/config';

// info aiHelper 专属数据库文件名（开发环境）
const AI_HELPER_DEV_DB_NAME = 'dev_aihelper.sqlite';

// info aiHelper 专属数据库文件名（生产环境）
const AI_HELPER_PROD_DB_NAME = 'aihelper.sqlite';

// info aiHelper 默认数据库文件名
const aiHelperDbBaseName = isDevelopment
  ? AI_HELPER_DEV_DB_NAME
  : AI_HELPER_PROD_DB_NAME;

// info 关闭数据库的回调参数
type KnexCloseProps = {
  onOk?: () => void;
  onError?: () => void;
};

// info 列定义（用于补齐新增字段/字段变更对比）
type ColumnDefinition = {
  columnName: string;
  definition: (table: Knex.TableBuilder) => void;
  type?: string;
  length?: number;
  nullable?: boolean;
};

// info 建表/补列入参
export type KnexCreateProps = {
  name: string;
  callback: (table: Knex.CreateTableBuilder) => void;
  columns?: ColumnDefinition[];
};

// info 插入入参
export type KnexInsertProps<T> = {
  name: string;
  data: T | T[];
};

// info 分页参数（aiHelper 内部使用）
export type PageTypeProps = {
  page?: number;
  pageSize?: number;
};

// info 查询入参
export type KnexQueryProps = PageTypeProps & {
  name: string;
  select?: string[] | string;
  where?: (string | number | boolean | number[])[];
  andWhere?: (string | number | boolean | number[])[][];
  join?: [string, string, string][];
  leftJoin?: [string, string, string][];
  orderBy?: string[];
};

// info 查询返回结构
export type KnexQueryReturn<T> = PageTypeProps & {
  total: number;
  list: T[];
};

// info 更新入参
export type KnexUpdateProps<T> = {
  name: string;
  data: T;
  id?: number | string;
  where?: (string | number | boolean)[];
};

// info 删除入参
export type KnexDeleteProps = {
  name: string;
  id?: number;
  where?: (string | number | boolean)[];
  andWhere?: (string | number | boolean | number[])[][];
};

// info SQLite 数据库服务（aiHelper 专属实例）
class AiHelperDatabaseService {
  // info knex 连接实例
  private db: Knex | null = null;

  // info 需要在 connect/invokeAll 时执行的注册函数列表（通常用于建表/补列）
  private functions: Array<() => Promise<void> | void> = [];

  // info 注册建表/迁移函数（可重复调用，必须幂等）
  register(fn: () => Promise<void> | void): void {
    this.functions.push(fn);
  }

  // info 判断是否已连接数据库
  isConnected(): boolean {
    return this.db !== null;
  }

  // info 批量执行所有已注册的函数（用于建表/补列）
  async invokeAll(): Promise<void> {
    for (let index = 0; index < this.functions.length; index++) {
      const func = this.functions[index];
      await func();
    }
  }

  // info 连接 aiHelper 专属数据库
  async connect(
    dbPath = aiHelperDbBaseName,
    callback?: () => void,
  ): Promise<void> {
    if (!this.db) {
      this.db = await knex({
        client: 'better-sqlite3',
        connection: {
          filename: path.join(DATABASE_PATH, dbPath),
        },
        useNullAsDefault: true,
      });
      // info 设置忙等待时间，避免短暂锁表时直接报错
      await this.db.raw('PRAGMA busy_timeout = 10000;');
      // info 使用 WAL 提升读写并发能力，降低锁冲突概率
      await this.db.raw('PRAGMA journal_mode = WAL;');
      // info WAL 常用同步级别，兼顾可靠性与性能
      await this.db.raw('PRAGMA synchronous = NORMAL;');
      await this.invokeAll();
      this.db.raw('PRAGMA foreign_keys = ON;');
      callback?.();
    }
  }

  // info 关闭 aiHelper 专属数据库连接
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

  // info 判断列是否需要更新（用于类型/长度/nullable 对比）
  private checkColumnNeedsUpdate(
    column: ColumnDefinition,
    columnInfo: Knex.ColumnInfo,
  ): boolean {
    const typeMismatch = column.type && columnInfo.type !== column.type;
    const lengthMismatch =
      column.length !== undefined && columnInfo.maxLength !== column.length;
    return Boolean(typeMismatch || lengthMismatch);
  }

  private isDuplicateColumnError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return message.toLowerCase().includes('duplicate column name');
  }

  // info 更新单个列定义（基于 alterTable）
  private async updateColumns({
    name,
    column,
  }: {
    name: string;
    column: ColumnDefinition;
  }): Promise<void> {
    if (!this.db) {
      return;
    }
    await this.db.schema.alterTable(name, (table) => {
      column.definition(table);
    });
  }

  // info 追加缺失列或更新不一致列
  private async addColumnsIfNotExists({
    name,
    columns,
  }: {
    name: string;
    columns: ColumnDefinition[];
  }): Promise<void> {
    if (!this.db) {
      return;
    }
    const tableExists = await this.db.schema.hasTable(name);
    if (!tableExists) {
      return;
    }

    for (const column of columns) {
      const hasColumn = await this.db.schema.hasColumn(name, column.columnName);
      if (!hasColumn) {
        try {
          await this.db.schema.alterTable(name, (table) => {
            column.definition(table);
          });
        } catch (error) {
          if (this.isDuplicateColumnError(error)) continue;
          throw error;
        }
        continue;
      }

      const columnInfo = await this.db(name).columnInfo(column.columnName);
      const needsUpdate = this.checkColumnNeedsUpdate(column, columnInfo);
      if (needsUpdate) {
        await this.updateColumns({ name, column });
      }
    }
  }

  // info 检查表是否存在
  public async isHaveTable(name: string): Promise<boolean> {
    if (!this.db) {
      return false;
    }
    return await this.db.schema.hasTable(name);
  }

  // info 创建表（不存在则创建，存在则补列/更新列）
  public async create({
    name,
    callback,
    columns,
  }: KnexCreateProps): Promise<void> {
    if (!this.db) {
      await this.connect(aiHelperDbBaseName, async () => {
        await this.create({ name, callback, columns });
      });
      return;
    }

    const tableExists = await this.isHaveTable(name);
    if (!tableExists) {
      await this.db.schema.createTable(name, callback);
      return;
    }

    if (columns?.length) {
      await this.addColumnsIfNotExists({ name, columns });
    }
  }

  // info 插入数据
  public async insertSql<T>({
    data,
    name,
  }: KnexInsertProps<T>): Promise<number[] | number | undefined> {
    if (!this.db) {
      throw new Error(`数据库连接未初始化，无法执行插入操作到表: ${name}`);
    }

    if (Array.isArray(data) && data.length === 0) {
      return [];
    }

    const id = await this.db(name).insert(data);

    if (Array.isArray(data)) {
      return id;
    }
    return id[0];
  }

  // info 计算总数（用于分页查询）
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
      throw new Error('数据库连接未初始化，无法执行查询');
    }

    const db = this.db(name);

    join?.forEach((item) => {
      db.join(item[0], item[1], item[2]);
    });
    leftJoin?.forEach((item) => {
      db.leftJoin(item[0], item[1], item[2]);
    });

    if (Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }

    if (orderBy && orderBy.length >= 2) {
      db.orderBy(orderBy[0], orderBy[1] as 'asc' | 'desc');
    }

    const withWhere = Boolean(where || andWhere);
    const countRows = await db
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean]),
          );
        }
        if (andWhere) {
          andWhere.forEach((res) => {
            queryBuilder.andWhere(
              ...(res as [string, string | number | boolean]),
            );
          });
        }
      })
      .count({ count: '*' });

    if (!withWhere) {
      return Number(
        (countRows as Array<{ count: number | string }>)[0]?.count ?? 0,
      );
    }
    return Number(
      (countRows as Array<{ count: number | string }>)[0]?.count ?? 0,
    );
  }

  // info 查询列表（支持分页）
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
      throw new Error('数据库连接未初始化，无法执行查询');
    }

    const offset = (Number(page) - 1) * Number(pageSize);
    const db = this.db(name);

    join?.forEach((item) => {
      db.join(item[0], item[1], item[2]);
    });
    leftJoin?.forEach((item) => {
      db.leftJoin(item[0], item[1], item[2]);
    });

    if (Array.isArray(select)) {
      db.select(...select);
    } else {
      db.select(select);
    }

    if (orderBy && orderBy.length >= 2) {
      db.orderBy(orderBy[0], orderBy[1] as 'asc' | 'desc');
    }

    const list = await db
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean]),
          );
        }
        if (andWhere) {
          andWhere.forEach((res) => {
            queryBuilder.andWhere(
              ...(res as [string, string | number | boolean]),
            );
          });
        }
      })
      .limit(Number(pageSize))
      .offset(offset);

    const total = await this.getTotal(props);

    return {
      total,
      list: list as unknown as T[],
      page,
      pageSize,
    };
  }

  // info 更新数据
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
            ...(where as [string, string | number | boolean]),
          );
          return;
        }
        if (id !== undefined) {
          queryBuilder.andWhere({ id });
        }
      })
      .update(data);

    return result !== undefined;
  }

  // info 删除数据
  public async deleteSql({
    name,
    id,
    where,
    andWhere,
  }: KnexDeleteProps): Promise<boolean> {
    if (!this.db) {
      throw new Error(`数据库连接未初始化，无法执行删除操作到表: ${name}`);
    }

    const result = await this.db(name)
      .modify((queryBuilder) => {
        if (where) {
          queryBuilder.andWhere(
            ...(where as [string, string | number | boolean]),
          );
        } else if (id !== undefined) {
          queryBuilder.andWhere({ id });
        }

        if (andWhere) {
          andWhere.forEach((res) => {
            queryBuilder.andWhere(
              ...(res as [string, string | number | boolean]),
            );
          });
        }
      })
      .delete();

    return result !== undefined;
  }
}

// info aiHelper 专属数据库实例（与主程序数据库隔离）
export const AiHelperKnexDatabase = new AiHelperDatabaseService();
