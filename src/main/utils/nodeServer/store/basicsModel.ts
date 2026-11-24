import Store, { Options } from 'electron-store';
import {
  GetByIdQueryProps,
  IncrementOrDecrementProps,
  KnexCreateProps,
  KnexCursorQueryProps,
  KnexCursorQueryReturn,
  KnexDatabase,
  KnexDeleteProps,
  KnexInsertProps,
  KnexQueryProps,
  KnexTransactionHandler,
  KnexQueryReturn,
  KnexUpdateProps,
  MaxQueryProps,
  MinQueryProps,
} from '../../sqlite3/knex';
import { StoreStorageKey } from '../../../consts';

type StoreApi = {
  set: <T>(key: StoreStorageKey, data: T) => void;
  get: <T>(key: StoreStorageKey) => T;
  delete: (key: StoreStorageKey) => void;
  has: (key: StoreStorageKey) => boolean;
};

export const store = new Store<Record<string, unknown>>({
  projectName: 'Yuna',
} as Options<Record<string, unknown>>) as unknown as StoreApi;

export class BasicsModel {
  public readonly store = store;

  public readonly setStore = <T>(key: StoreStorageKey, data: T) => {
    return store.set(key, data);
  };

  public readonly getStore = <T>(key: StoreStorageKey): T => {
    return store.get(key) as T;
  };

  public readonly removeStore = (key: StoreStorageKey) => {
    return store.delete(key);
  };

  public readonly hasStore = (key: StoreStorageKey) => {
    return store.has(key);
  };

  public async create(data: KnexCreateProps) {
    return await KnexDatabase.create(data);
  }

  public async transaction<T>(handler: KnexTransactionHandler<T>): Promise<T> {
    return await KnexDatabase.transaction(handler);
  }

  public async isHaveTable(data: StoreStorageKey) {
    return await KnexDatabase.isHaveTable(data);
  }

  public async insertSql<T>(
    data: KnexInsertProps<T>,
  ): Promise<number[] | number | undefined> {
    return await KnexDatabase.insertSql<T>(data);
  }

  public async querySql<T>(data: KnexQueryProps): Promise<KnexQueryReturn<T>> {
    return await KnexDatabase.getSql<T>(data);
  }

  // info 游标分页查询（keyset）：不查总数，适合深列表翻页
  public async queryCursorSql<T>(
    data: KnexCursorQueryProps,
  ): Promise<KnexCursorQueryReturn<T>> {
    return await KnexDatabase.getSqlByCursor<T>(data);
  }

  public async updateSql<T>(data: KnexUpdateProps<T>): Promise<boolean> {
    return await KnexDatabase.updateSql<T>(data);
  }

  public async deleteSql(data: KnexDeleteProps): Promise<boolean> {
    return await KnexDatabase.deleteSql(data);
  }

  public async getSqlById<T>(data: GetByIdQueryProps): Promise<T | undefined> {
    return await KnexDatabase.getById(data);
  }

  public async decrementSql(
    data: IncrementOrDecrementProps,
  ): Promise<number | undefined> {
    return await KnexDatabase.decrement(data);
  }

  public async incrementSql(
    data: IncrementOrDecrementProps,
  ): Promise<number | undefined> {
    return await KnexDatabase.increment(data);
  }

  public async truncateSql(key: StoreStorageKey) {
    return await KnexDatabase.truncateSql(key);
  }

  public async maxSql(data: MaxQueryProps) {
    return await KnexDatabase.maxSql(data);
  }

  public async minSql(data: MinQueryProps) {
    return await KnexDatabase.minSql(data);
  }

  // info 注册函数
  public registerSqlCreate(fn: () => void): void {
    KnexDatabase.register(fn);
  }

  // info 参数校验包装函数
  public fieldVerify<T>(
    verifyT: { parse: (data: T) => void },
    verifyData: T,
  ): T {
    try {
      return verifyT.parse(verifyData) as T;
    } catch (e) {
      throw (e as { errors: string })?.errors || '参数校验错误';
    }
  }
}
