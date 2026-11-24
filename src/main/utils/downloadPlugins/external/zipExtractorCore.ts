// info 插件 ZIP 解包核心：直接从磁盘流式读取归档，逐条目落盘并校验安全限额

import { createWriteStream } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { open } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import {
  MAX_ARCHIVE_BYTES,
  MAX_ENTRY_COUNT,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  normalizeEntryPath,
  resolveInside,
} from './security';

/** 解包结果 */
export interface ZipExtractResult {
  /** 文件条目数 */
  fileCount: number;
  /** 声明的解压后总字节数 */
  totalBytes: number;
}

/** 读取 ZIP 条目流 */
const openEntryStream = (
  zipFile: ZipFile,
  entry: Entry,
): Promise<NodeJS.ReadableStream> =>
  new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        reject(error ?? new Error(`读取插件包条目失败：${entry.fileName}`));
        return;
      }
      resolve(stream);
    });
  });

/** 校验 ZIP 条目安全属性 */
const assertZipEntry = (entry: Entry): void => {
  if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
    throw new Error(`插件包禁止加密条目：${entry.fileName}`);
  }
  const mode = (entry.externalFileAttributes >>> 16) & 0xffff;
  if ((mode & 0xf000) === 0xa000) {
    throw new Error(`插件包禁止符号链接条目：${entry.fileName}`);
  }
  if (entry.uncompressedSize > MAX_FILE_BYTES) {
    throw new Error(`插件包文件过大：${entry.fileName}`);
  }
};

/**
 * 流式解压 ZIP 到暂存目录（不整包读入内存）。
 * @param archivePath 归档路径
 * @param destDir 目标目录
 * @returns 条目数与解压后总字节数
 */
export const extractZipInline = async (
  archivePath: string,
  destDir: string,
): Promise<ZipExtractResult> => {
  const archiveStat = await fsp.stat(archivePath);
  if (archiveStat.size > MAX_ARCHIVE_BYTES) {
    throw new Error('插件压缩包体积超过限制');
  }
  await fsp.mkdir(destDir, { recursive: true });
  const seen = new Set<string>();
  let fileCount = 0;
  let totalBytes = 0;
  let actualTotalBytes = 0;

  await new Promise<void>((resolve, reject) => {
    // info 从磁盘按需读取条目，避免大归档一次性整包读入内存
    open(archivePath, { lazyEntries: true, validateEntrySizes: true }, (openError, zipFile) => {
      if (openError || !zipFile) {
        reject(openError ?? new Error('插件压缩包无法打开'));
        return;
      }
      let settled = false;
      /** 结束并关闭压缩包 */
      const finish = (error?: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        zipFile.close();
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      zipFile.on('error', (error: Error) => finish(error));
      zipFile.on('end', () => finish());
      zipFile.on('entry', (entry: Entry) => {
        void (async () => {
          assertZipEntry(entry);
          const isDirectory = entry.fileName.endsWith('/');
          const relative = normalizeEntryPath(entry.fileName);
          if (seen.has(relative)) {
            throw new Error(`插件包条目重复：${entry.fileName}`);
          }
          seen.add(relative);
          fileCount += 1;
          totalBytes += entry.uncompressedSize;
          if (fileCount > MAX_ENTRY_COUNT) {
            throw new Error(`插件包文件数量超过限制：${MAX_ENTRY_COUNT}`);
          }
          if (totalBytes > MAX_TOTAL_BYTES) {
            throw new Error('插件包解压后体积超过限制');
          }
          const target = resolveInside(destDir, relative);
          if (isDirectory) {
            await fsp.mkdir(target, { recursive: true });
            zipFile.readEntry();
            return;
          }
          await fsp.mkdir(path.dirname(target), { recursive: true });
          const stream = await openEntryStream(zipFile, entry);
          let written = 0;
          const limiter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
              written += chunk.length;
              if (written > MAX_FILE_BYTES) {
                callback(new Error(`单文件解压超限：${entry.fileName}`));
                return;
              }
              if (actualTotalBytes + written > MAX_TOTAL_BYTES) {
                callback(new Error('压缩包解压总量超过安全限制'));
                return;
              }
              callback(null, chunk);
            },
          });
          await pipeline(stream, limiter, createWriteStream(target));
          actualTotalBytes += written;
          zipFile.readEntry();
        })().catch((error: unknown) => {
          finish(error instanceof Error ? error : new Error(String(error)));
        });
      });
      zipFile.readEntry();
    });
  });

  return { fileCount, totalBytes };
};
