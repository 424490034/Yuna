import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  atomicWriteFile,
  encodeStorageData,
  readFileSize,
  scanStorageUsage,
  toStorageEntry,
  toStorageError,
} from './fsStorageHelpers';
import {
  DEFAULT_FS_STORAGE_ENTRIES,
  DEFAULT_FS_STORAGE_FILE_BYTES,
  DEFAULT_FS_STORAGE_QUOTA_BYTES,
  FsStorageError,
  type FsStorageEntry,
  type FsStorageOptions,
  type FsStorageReadOptions,
  type FsStorageStat,
  type FsStorageUsage,
  type FsStorageWriteOptions,
  type PluginFsStorage,
} from './fsStorageTypes';
import {
  FsStoragePathError,
  resolveStoragePath,
  resolveStorageWritePath,
} from './pathSandbox';

export {
  DEFAULT_FS_STORAGE_ENTRIES,
  DEFAULT_FS_STORAGE_FILE_BYTES,
  DEFAULT_FS_STORAGE_QUOTA_BYTES,
  FsStorageError,
};
export type {
  FsStorageEntry,
  FsStorageOptions,
  FsStorageReadOptions,
  FsStorageStat,
  FsStorageUsage,
  FsStorageWriteOptions,
  PluginFsStorage,
};

/**
 * 创建插件文件存储
 * @param options 存储参数
 * @returns 文件存储接口
 */
export const createFsStorage = (options: FsStorageOptions): PluginFsStorage => {
  const root = path.resolve(options.root);
  const quotaBytes = options.quotaBytes ?? DEFAULT_FS_STORAGE_QUOTA_BYTES;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_FS_STORAGE_FILE_BYTES;
  const maxEntries = options.maxEntries ?? DEFAULT_FS_STORAGE_ENTRIES;

  /** 确保根目录存在 */
  const ensureRoot = async (): Promise<void> => {
    await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  };

  return {
    async exists(relPath: string): Promise<boolean> {
      await ensureRoot();
      try {
        await resolveStoragePath(root, relPath);
        return true;
      } catch (error) {
        if (
          error instanceof FsStoragePathError &&
          error.code === 'fs.storage.not_found'
        ) {
          return false;
        }
        return toStorageError(error);
      }
    },

    async stat(relPath: string): Promise<FsStorageStat> {
      await ensureRoot();
      try {
        const target = await resolveStoragePath(root, relPath);
        const stat = await fsp.lstat(target);
        return {
          size: stat.size,
          isFile: stat.isFile(),
          isDirectory: stat.isDirectory(),
          mtimeMs: stat.mtimeMs,
        };
      } catch (error) {
        return toStorageError(error);
      }
    },

    async read(
      relPath: string,
      readOptions: FsStorageReadOptions = {},
    ): Promise<string> {
      await ensureRoot();
      const encoding = readOptions.encoding ?? 'utf8';
      try {
        const target = await resolveStoragePath(root, relPath);
        const stat = await fsp.lstat(target);
        if (stat.isDirectory()) {
          throw new FsStorageError('fs.storage.not_a_file', '路径不是文件');
        }
        if (stat.size > maxFileBytes) {
          throw new FsStorageError(
            'fs.storage.file_too_large',
            '文件超过单次读取上限',
          );
        }
        const buffer = await fsp.readFile(target);
        return buffer.toString(encoding);
      } catch (error) {
        return toStorageError(error);
      }
    },

    async write(
      relPath: string,
      data: string | Uint8Array,
      writeOptions: FsStorageWriteOptions = {},
    ): Promise<void> {
      await ensureRoot();
      const overwrite = writeOptions.overwrite ?? true;
      const bytes = encodeStorageData(data, writeOptions.encoding ?? 'utf8');
      if (bytes.byteLength > maxFileBytes) {
        throw new FsStorageError(
          'fs.storage.file_too_large',
          '写入数据超过单文件上限',
        );
      }
      try {
        const target = await resolveStorageWritePath(root, relPath);
        const existingSize = await readFileSize(target);
        if (existingSize !== null && !overwrite) {
          throw new FsStorageError(
            'fs.storage.overwrite_required',
            '目标文件已存在且未允许覆盖',
          );
        }
        const usage = await scanStorageUsage(root);
        const projected =
          usage.bytes - (existingSize ?? 0) + bytes.byteLength;
        if (projected > quotaBytes) {
          throw new FsStorageError(
            'fs.storage.quota_exceeded',
            '插件存储用量超过配额',
          );
        }
        await atomicWriteFile(target, bytes);
      } catch (error) {
        return toStorageError(error);
      }
    },

    async delete(relPath: string): Promise<boolean> {
      await ensureRoot();
      try {
        const target = await resolveStoragePath(root, relPath);
        const stat = await fsp.lstat(target);
        if (stat.isDirectory()) {
          throw new FsStorageError(
            'fs.storage.not_a_file',
            '路径不是文件，禁止递归删除',
          );
        }
        await fsp.unlink(target);
        return true;
      } catch (error) {
        if (
          error instanceof FsStoragePathError &&
          error.code === 'fs.storage.not_found'
        ) {
          return false;
        }
        return toStorageError(error);
      }
    },

    async rename(source: string, target: string): Promise<void> {
      await ensureRoot();
      try {
        const from = await resolveStoragePath(root, source);
        const to = await resolveStorageWritePath(root, target);
        await fsp.mkdir(path.dirname(to), { recursive: true, mode: 0o700 });
        await fsp.rename(from, to);
      } catch (error) {
        return toStorageError(error);
      }
    },

    async mkdir(relPath: string): Promise<void> {
      await ensureRoot();
      try {
        const target = await resolveStorageWritePath(root, relPath);
        try {
          const stat = await fsp.lstat(target);
          if (!stat.isDirectory()) {
            throw new FsStorageError(
              'fs.storage.not_a_directory',
              '目标路径已存在且不是目录',
            );
          }
          return;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
          }
        }
        await fsp.mkdir(target, { recursive: true, mode: 0o700 });
      } catch (error) {
        return toStorageError(error);
      }
    },

    async list(relPath = ''): Promise<FsStorageEntry[]> {
      await ensureRoot();
      try {
        const target = await resolveStoragePath(root, relPath);
        const stat = await fsp.lstat(target);
        if (!stat.isDirectory()) {
          throw new FsStorageError('fs.storage.not_a_directory', '路径不是目录');
        }
        const entries = await fsp.readdir(target, { withFileTypes: true });
        if (entries.length > maxEntries) {
          throw new FsStorageError(
            'fs.storage.too_many_entries',
            '目录条目超过上限',
          );
        }
        const base = relPath ? `${relPath.replace(/\/+$/, '')}/` : '';
        const result: FsStorageEntry[] = [];
        for (const entry of entries) {
          if (entry.isSymbolicLink()) {
            continue;
          }
          const child = await fsp.lstat(path.join(target, entry.name));
          result.push(toStorageEntry(base, entry.name, child));
        }
        return result.sort((left, right) => left.path.localeCompare(right.path));
      } catch (error) {
        return toStorageError(error);
      }
    },

    async usage(): Promise<FsStorageUsage> {
      await ensureRoot();
      try {
        const usage = await scanStorageUsage(root);
        return { ...usage, quotaBytes };
      } catch (error) {
        return toStorageError(error);
      }
    },
  };
};
