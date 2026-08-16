// info 后端数据存储抽象层
// info 提供 ISyncStorage 接口 + MemorySyncStorage（内存） + FileSyncStorage（文件）实现
// info 支持 CRUD、TTL 过期清理

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { aiLogger } from '../../../../logger';

// info 存储条目接口
export interface StorageEntry<T = unknown> {
  // info 唯一标识
  id: string;
  // info 存储的数据
  data: T;
  // info 创建时间戳
  createdAt: number;
  // info 最后修改时间戳
  updatedAt: number;
  // info TTL 过期时间戳（可选，0 表示永不过期）
  expiresAt?: number;
}

// info 存储查询选项
export interface StorageQueryOptions {
  // info 排序字段
  orderBy?: 'createdAt' | 'updatedAt';
  // info 排序方向
  orderDirection?: 'asc' | 'desc';
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info 同步存储抽象接口
export interface ISyncStorage<T = unknown> {
  // info 创建条目
  create(id: string, data: T, ttlMs?: number): Promise<StorageEntry<T>>;
  // info 读取条目
  read(id: string): Promise<StorageEntry<T> | null>;
  // info 更新条目
  update(id: string, data: Partial<T>): Promise<StorageEntry<T> | null>;
  // info 删除条目
  delete(id: string): Promise<boolean>;
  // info 检查条目是否存在
  exists(id: string): Promise<boolean>;
  // info 列出所有条目
  list(options?: StorageQueryOptions): Promise<StorageEntry<T>[]>;
  // info 清空所有条目
  clear(): Promise<void>;
  // info 清理过期条目
  cleanExpired(): Promise<number>;
  // info 获取条目数量
  count(): Promise<number>;
}

// info 内存存储实现（开发环境）
export class MemorySyncStorage<T = unknown> implements ISyncStorage<T> {
  // info 内部存储 Map
  private store: Map<string, StorageEntry<T>> = new Map();

  // info 创建条目
  async create(
    id: string,
    data: T,
    ttlMs?: number,
  ): Promise<StorageEntry<T>> {
    const now = Date.now();
    const entry: StorageEntry<T> = {
      id,
      data,
      createdAt: now,
      updatedAt: now,
      expiresAt: ttlMs !== undefined ? now + ttlMs : undefined,
    };

    if (this.store.has(id)) {
      throw new Error(`条目已存在: ${id}`);
    }

    this.store.set(id, entry);
    return entry;
  }

  // info 读取条目
  async read(id: string): Promise<StorageEntry<T> | null> {
    const entry = this.store.get(id);
    if (!entry) {
      return null;
    }

    // info 检查是否过期
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(id);
      return null;
    }

    return entry;
  }

  // info 更新条目
  async update(
    id: string,
    data: Partial<T>,
  ): Promise<StorageEntry<T> | null> {
    const entry = this.store.get(id);
    if (!entry) {
      return null;
    }

    // info 检查是否过期
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(id);
      return null;
    }

    // info 合并数据
    entry.data = { ...entry.data, ...data } as T;
    entry.updatedAt = Date.now();
    this.store.set(id, entry);
    return entry;
  }

  // info 删除条目
  async delete(id: string): Promise<boolean> {
    return this.store.delete(id);
  }

  // info 检查是否存在
  async exists(id: string): Promise<boolean> {
    const entry = this.store.get(id);
    if (!entry) return false;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(id);
      return false;
    }
    return true;
  }

  // info 列出所有条目
  async list(options?: StorageQueryOptions): Promise<StorageEntry<T>[]> {
    const now = Date.now();
    // info 过滤过期条目（严格大于，与 read/cleanExpired 的 `<=` 过期判定对称）
    const entries = Array.from(this.store.values()).filter(
      (e) => !e.expiresAt || e.expiresAt > now,
    );

    // info 排序
    const orderBy = options?.orderBy ?? 'createdAt';
    const orderDirection = options?.orderDirection ?? 'desc';
    entries.sort((a, b) => {
      const cmp = a[orderBy] - b[orderBy];
      return orderDirection === 'asc' ? cmp : -cmp;
    });

    // info 分页
    let result = entries;
    if (options?.offset) {
      result = result.slice(options.offset);
    }
    if (options?.limit) {
      result = result.slice(0, options.limit);
    }

    return result;
  }

  // info 清理过期条目
  async cleanExpired(): Promise<number> {
    const now = Date.now();
    let cleaned = 0;
    for (const [id, entry] of this.store.entries()) {
      if (entry.expiresAt && entry.expiresAt <= now) {
        this.store.delete(id);
        cleaned++;
      }
    }
    return cleaned;
  }

  // info 清空所有条目
  async clear(): Promise<void> {
    this.store.clear();
  }

  // info 获取条目数量
  async count(): Promise<number> {
    const now = Date.now();
    let count = 0;
    for (const entry of this.store.values()) {
      // info 未过期判定与 read/cleanExpired 的 `<=` 过期判定对称（相等即过期）
      if (!entry.expiresAt || entry.expiresAt > now) {
        count++;
      }
    }
    return count;
  }
}

// info 文件存储实现（生产环境）
export class FileSyncStorage<T = unknown> implements ISyncStorage<T> {
  // info 存储目录路径
  private storeDir: string;

  constructor(storeDir: string) {
    this.storeDir = storeDir;
  }

  // info 确保存储目录存在
  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.storeDir, { recursive: true });
  }

  // info 获取条目文件路径
  private getFilePath(id: string): string {
    // info 对 ID 进行安全编码（防止路径穿越）
    const safeId = Buffer.from(id).toString('hex');
    return path.join(this.storeDir, `${safeId}.json`);
  }

  // info 创建条目
  async create(
    id: string,
    data: T,
    ttlMs?: number,
  ): Promise<StorageEntry<T>> {
    await this.ensureDir();
    const filePath = this.getFilePath(id);

    // info 检查文件是否已存在
    try {
      await fs.access(filePath);
      throw new Error(`条目已存在: ${id}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }

    const now = Date.now();
    const entry: StorageEntry<T> = {
      id,
      data,
      createdAt: now,
      updatedAt: now,
      expiresAt: ttlMs !== undefined ? now + ttlMs : undefined,
    };

    await fs.writeFile(filePath, JSON.stringify(entry), 'utf-8');
    return entry;
  }

  // info 读取条目
  async read(id: string): Promise<StorageEntry<T> | null> {
    const filePath = this.getFilePath(id);
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const entry: StorageEntry<T> = JSON.parse(content);

      // info 检查是否过期
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        await fs.unlink(filePath).catch(() => {});
        return null;
      }

      return entry;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      aiLogger.error(`读取存储条目失败: ${id}`, err);
      return null;
    }
  }

  // info 更新条目
  async update(
    id: string,
    data: Partial<T>,
  ): Promise<StorageEntry<T> | null> {
    const filePath = this.getFilePath(id);
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const entry: StorageEntry<T> = JSON.parse(content);

      // info 检查是否过期
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        await fs.unlink(filePath).catch(() => {});
        return null;
      }

      // info 合并数据
      entry.data = { ...entry.data, ...data } as T;
      entry.updatedAt = Date.now();

      await fs.writeFile(filePath, JSON.stringify(entry), 'utf-8');
      return entry;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      aiLogger.error(`更新存储条目失败: ${id}`, err);
      throw err;
    }
  }

  // info 删除条目
  async delete(id: string): Promise<boolean> {
    const filePath = this.getFilePath(id);
    try {
      await fs.unlink(filePath);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      aiLogger.error(`删除存储条目失败: ${id}`, err);
      throw err;
    }
  }

  // info 清空所有条目
  async clear(): Promise<void> {
    await this.ensureDir();
    const files = await fs.readdir(this.storeDir);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      await fs.unlink(path.join(this.storeDir, file)).catch(() => {});
    }
  }

  // info 检查是否存在
  async exists(id: string): Promise<boolean> {
    const entry = await this.read(id);
    return entry !== null;
  }

  // info 列出所有条目
  async list(options?: StorageQueryOptions): Promise<StorageEntry<T>[]> {
    await this.ensureDir();
    const files = await fs.readdir(this.storeDir);
    const now = Date.now();
    const entries: StorageEntry<T>[] = [];

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const content = await fs.readFile(
          path.join(this.storeDir, file),
          'utf-8',
        );
        const entry: StorageEntry<T> = JSON.parse(content);

        // info 跳过过期条目
        if (entry.expiresAt && entry.expiresAt <= now) {
          await fs
            .unlink(path.join(this.storeDir, file))
            .catch(() => {});
          continue;
        }

        entries.push(entry);
      } catch (err) {
        aiLogger.error(`读取条目文件失败: ${file}`, err);
      }
    }

    // info 排序
    const orderBy = options?.orderBy ?? 'createdAt';
    const orderDirection = options?.orderDirection ?? 'desc';
    entries.sort((a, b) => {
      const cmp = a[orderBy] - b[orderBy];
      return orderDirection === 'asc' ? cmp : -cmp;
    });

    // info 分页
    let result = entries;
    if (options?.offset) {
      result = result.slice(options.offset);
    }
    if (options?.limit) {
      result = result.slice(0, options.limit);
    }

    return result;
  }

  // info 清理过期条目
  async cleanExpired(): Promise<number> {
    await this.ensureDir();
    const files = await fs.readdir(this.storeDir);
    const now = Date.now();
    let cleaned = 0;

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const content = await fs.readFile(
          path.join(this.storeDir, file),
          'utf-8',
        );
        const entry: StorageEntry<T> = JSON.parse(content);

        if (entry.expiresAt && entry.expiresAt <= now) {
          await fs.unlink(path.join(this.storeDir, file));
          cleaned++;
        }
      } catch (err) {
        aiLogger.error(`清理过期条目失败: ${file}`, err);
      }
    }

    return cleaned;
  }

  // info 获取条目数量
  async count(): Promise<number> {
    await this.ensureDir();
    const files = await fs.readdir(this.storeDir);
    const now = Date.now();
    let count = 0;

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const content = await fs.readFile(
          path.join(this.storeDir, file),
          'utf-8',
        );
        const entry: StorageEntry<T> = JSON.parse(content);

        // info 未过期判定与 read/cleanExpired 的 `<=` 过期判定对称（相等即过期）
        if (!entry.expiresAt || entry.expiresAt > now) {
          count++;
        }
      } catch {
        // info 忽略无法解析的文件
      }
    }

    return count;
  }
}

// info 创建默认存储实例（开发环境用内存，生产环境用文件）
export function createSyncStorage<T = unknown>(
  storeDir?: string,
): ISyncStorage<T> {
  if (storeDir) {
    return new FileSyncStorage<T>(storeDir);
  }
  return new MemorySyncStorage<T>();
}