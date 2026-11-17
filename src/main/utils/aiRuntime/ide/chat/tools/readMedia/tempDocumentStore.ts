/**
 * tempDocumentStore — 临时文档落盘与回收服务
 * 负责原子创建、容量回收与过期清理；所有失败均转为返回值，
 * 清理异常不影响创建与主读取流程。
 */

import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  planTempDocumentCleanup,
  sanitizeTempDocumentName,
  TEMP_DOCUMENT_MAX_COUNT,
  TEMP_DOCUMENT_MAX_SINGLE_BYTES,
  TEMP_DOCUMENT_MAX_TOTAL_BYTES,
  TEMP_DOCUMENT_TTL_MS,
  type TempDocumentMeta,
} from './tempDocumentLifecycleCore';

/** 临时文档存储参数 */
export interface TempDocumentStoreOptions {
  /** 存储目录绝对路径 */
  rootDir: string;
  /** 对外展示前缀（如 media-docs，用于拼接 local:// 引用） */
  displayPrefix?: string;
  /** 保留期（毫秒） */
  ttlMs?: number;
  /** 数量上限 */
  maxCount?: number;
  /** 总字节上限 */
  maxTotalBytes?: number;
  /** 单份文档字节上限 */
  maxSingleBytes?: number;
}

/** 崩溃遗留临时文件的最小存活期（毫秒，短于此不清理以免误删在途写入） */
const STALE_TEMP_FILE_MS = 10 * 60 * 1000;

/** 临时文档引用 */
export interface TempDocumentRef {
  /** 文件名 */
  name: string;
  /** 绝对路径 */
  absPath: string;
  /** 展示路径（displayPrefix/name，可拼为 local://） */
  displayPath: string;
  /** 字节数 */
  bytes: number;
}

/** 清理结果 */
export interface TempDocumentCleanupResult {
  /** 已删除文件名 */
  removed: string[];
  /** 删除失败项 */
  failed: Array<{ name: string; message: string }>;
  /** 扫描到的文档数 */
  scanned: number;
}

/** 生成带序号的文件名（保留原扩展名） */
function withSequence(name: string, sequence: number): string {
  if (sequence === 0) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  return dot > 0
    ? `${name.slice(0, dot)}-${sequence}${name.slice(dot)}`
    : `${name}-${sequence}`;
}

/** 临时文档存储 */
export class TempDocumentStore {
  private readonly rootDir: string;
  private readonly displayPrefix: string;
  private readonly ttlMs: number;
  private readonly maxCount: number;
  private readonly maxTotalBytes: number;
  private readonly maxSingleBytes: number;

  constructor(options: TempDocumentStoreOptions) {
    this.rootDir = options.rootDir;
    this.displayPrefix = options.displayPrefix ?? '';
    this.ttlMs = options.ttlMs ?? TEMP_DOCUMENT_TTL_MS;
    this.maxCount = options.maxCount ?? TEMP_DOCUMENT_MAX_COUNT;
    this.maxTotalBytes = options.maxTotalBytes ?? TEMP_DOCUMENT_MAX_TOTAL_BYTES;
    this.maxSingleBytes = options.maxSingleBytes ?? TEMP_DOCUMENT_MAX_SINGLE_BYTES;
  }

  /** 选择未占用的文件名 */
  private async uniqueName(baseName: string): Promise<string> {
    for (let sequence = 0; sequence < 100; sequence += 1) {
      const candidate = withSequence(baseName, sequence);
      try {
        await stat(join(this.rootDir, candidate));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return candidate;
        }
        throw error;
      }
    }
    return withSequence(baseName, Date.now());
  }

  /**
   * 创建临时文档（原子写入）。
   * 内容为空、超单份上限或写盘失败时返回 null；容量回收失败不影响返回。
   */
  async create(input: { suggestedName: string; content: string | Buffer }): Promise<TempDocumentRef | null> {
    const buffer = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content, 'utf8');
    if (buffer.length === 0 || buffer.length > this.maxSingleBytes) {
      return null;
    }
    const tempPath = join(
      this.rootDir,
      `.tmp-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`,
    );
    try {
      await mkdir(this.rootDir, { recursive: true });
      const name = await this.uniqueName(sanitizeTempDocumentName(input.suggestedName));
      const absPath = join(this.rootDir, name);
      await writeFile(tempPath, buffer, { flag: 'wx' });
      await rename(tempPath, absPath);
      // 容量回收为尽力而为：失败不撤销已创建的文档
      await this.cleanup().catch(() => undefined);
      return {
        name,
        absPath,
        displayPath: this.displayPrefix ? `${this.displayPrefix}/${name}` : name,
        bytes: buffer.length,
      };
    } catch {
      await rm(tempPath, { force: true }).catch(() => undefined);
      return null;
    }
  }

  /** 列出当前临时文档（目录缺失或读取失败返回空列表） */
  async list(): Promise<TempDocumentMeta[]> {
    let names: string[];
    try {
      names = await readdir(this.rootDir);
    } catch {
      return [];
    }
    const documents: TempDocumentMeta[] = [];
    for (const name of names) {
      if (name.startsWith('.tmp-')) {
        continue;
      }
      try {
        const info = await stat(join(this.rootDir, name));
        if (info.isFile()) {
          documents.push({ name, bytes: info.size, mtimeMs: info.mtimeMs });
        }
      } catch {
        /* 单个文件读取失败不影响其余文档 */
      }
    }
    return documents;
  }

  /** 列出崩溃遗留的 .tmp-* 文件（仅超过存活期的项，避免误删在途写入） */
  private async listStaleTempFiles(nowMs: number): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.rootDir);
    } catch {
      return [];
    }
    const stale: string[] = [];
    for (const name of names) {
      if (!name.startsWith('.tmp-')) {
        continue;
      }
      try {
        const info = await stat(join(this.rootDir, name));
        if (info.isFile() && nowMs - info.mtimeMs >= STALE_TEMP_FILE_MS) {
          stale.push(name);
        }
      } catch {
        /* 单个文件读取失败不影响其余文件 */
      }
    }
    return stale;
  }

  /** 执行 TTL、容量与崩溃遗留临时文件回收（永不抛出） */
  async cleanup(nowMs: number = Date.now()): Promise<TempDocumentCleanupResult> {
    const documents = await this.list();
    const plan = planTempDocumentCleanup({
      documents,
      nowMs,
      ttlMs: this.ttlMs,
      maxCount: this.maxCount,
      maxTotalBytes: this.maxTotalBytes,
    });
    const staleTempFiles = await this.listStaleTempFiles(nowMs);
    const victims = [...new Set([...plan.expired, ...plan.overflow, ...staleTempFiles])];
    const removed: string[] = [];
    const failed: Array<{ name: string; message: string }> = [];
    for (const name of victims) {
      // 防御：删除目标必须是当前目录内的裸文件名
      if (name.includes('/') || name.includes('\\') || name.includes('..')) {
        failed.push({ name, message: 'unsafe document name' });
        continue;
      }
      try {
        await rm(join(this.rootDir, name), { force: true });
        removed.push(name);
      } catch (error) {
        failed.push({
          name,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { removed, failed, scanned: documents.length };
  }
}
