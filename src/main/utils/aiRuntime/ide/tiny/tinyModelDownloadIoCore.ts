/**
 * Tiny 下载 IO 核心：并发下载到暂存目录、进度汇总、文件校验与原子发布。
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { createDownloadQueue, DownloadError } from '../downloads/downloadQueueCore';
import type { DownloadProgress, DownloadTask } from '../downloads/downloadTypes';
import {
  TINY_MODEL_MANIFEST_FILE,
  type TinyModelFileEntry,
  type TinyModelManifest,
} from './tinyModelCacheTypes';
import { TinyModelDownloadError, type TinyModelDownloadProgress } from './tinyModelDownloadTypes';

/** 暂存下载参数 */
export interface StagingDownloadParams {
  /** 暂存目录 */
  stagingDir: string;
  /** 下载基地址 */
  baseUrl: string;
  /** 校验后的清单 */
  manifest: TinyModelManifest;
  /** 并发数 */
  concurrency: number;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (progress: TinyModelDownloadProgress) => void;
}

/**
 * 构造文件下载地址。
 * @param baseUrl 下载基地址
 * @param name 安全相对文件名
 * @returns 完整 URL
 */
function buildFileUrl(baseUrl: string, name: string): string {
  try {
    /** 保证以斜杠结尾的基地址 */
    const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    /** 逐段编码后的相对路径 */
    const relative = name.split('/').map((segment) => encodeURIComponent(segment)).join('/');
    return new URL(relative, prefix).toString();
  } catch (error) {
    /** 地址错误说明 */
    const message = error instanceof Error ? error.message : String(error);
    throw new TinyModelDownloadError('download-failed', `下载地址非法: ${message}`);
  }
}

/**
 * 将任意异常归一化为可识别的下载错误。
 * @param error 原始异常
 * @param signal 外部取消信号
 * @returns 归一化错误
 */
function normalizeDownloadError(error: unknown, signal?: AbortSignal): Error {
  if (error instanceof TinyModelDownloadError || error instanceof DownloadError) {
    return error;
  }
  if (signal?.aborted) {
    return new TinyModelDownloadError('cancelled', '下载已取消');
  }
  /** 兜底错误说明 */
  const message = error instanceof Error ? error.message : String(error);
  return new TinyModelDownloadError('download-failed', message);
}

/**
 * 校验暂存目录内文件存在且大小一致（摘要已由下载器校验）。
 * @param stagingDir 暂存目录
 * @param files 清单文件条目
 */
export function verifyStagedFiles(stagingDir: string, files: TinyModelFileEntry[]): void {
  for (const file of files) {
    /** 暂存文件路径 */
    const target = path.join(stagingDir, file.name);
    if (!fs.existsSync(target) || !fs.statSync(target).isFile() || fs.statSync(target).size !== file.bytes) {
      throw new TinyModelDownloadError('download-failed', `文件校验未通过: ${file.name}`);
    }
  }
}

/**
 * 写入落盘清单。
 * @param stagingDir 暂存目录
 * @param manifest 校验后的清单
 */
export function writeManifestFile(stagingDir: string, manifest: TinyModelManifest): void {
  fs.writeFileSync(path.join(stagingDir, TINY_MODEL_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * 在版本目录同级创建唯一暂存目录。
 * @param versionDir 版本目录
 * @returns 暂存目录
 */
export function createStagingDir(versionDir: string): string {
  return path.join(path.dirname(versionDir), `.staging-${path.basename(versionDir)}-${randomUUID()}`);
}

/**
 * 删除目录（不存在或失败时忽略）。
 * @param dir 目录路径
 */
export async function cleanupDir(dir: string): Promise<void> {
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * 原子发布暂存目录：先移走旧版本，再替换，失败时回滚。
 * @param params 发布参数
 */
export async function publishStaging(params: { stagingDir: string; versionDir: string }): Promise<void> {
  /** 暂存目录 */
  const stagingDir = params.stagingDir;
  /** 版本目录 */
  const versionDir = params.versionDir;
  /** 旧版本备份目录 */
  const backupDir = `${versionDir}.bak-${randomUUID()}`;
  /** 是否已备份旧版本 */
  let backedUp = false;
  if (fs.existsSync(versionDir)) {
    await fs.promises.rename(versionDir, backupDir);
    backedUp = true;
  }
  try {
    await fs.promises.rename(stagingDir, versionDir);
  } catch (error) {
    if (backedUp) {
      await fs.promises.rename(backupDir, versionDir).catch(() => undefined);
    }
    /** 发布错误说明 */
    const message = error instanceof Error ? error.message : String(error);
    throw new TinyModelDownloadError('publish-failed', message);
  }
  if (backedUp) {
    await cleanupDir(backupDir);
  }
}

/**
 * 并发下载全部文件到暂存目录并汇总进度。
 * @param params 下载参数
 */
export async function downloadIntoStaging(params: StagingDownloadParams): Promise<void> {
  const { stagingDir, baseUrl, manifest, concurrency, modelKey, version, signal, onProgress } = params;
  /** 任务 id 到文件条目映射 */
  const fileById = new Map<string, TinyModelFileEntry>();
  /** 任务 id 到已接收字节映射 */
  const received = new Map<string, number>();
  /** 已完成文件数 */
  let completed = 0;
  /** 汇总并上报进度 */
  const emit = (file: string | null): void => {
    /** 已接收总字节数 */
    let receivedBytes = 0;
    for (const value of received.values()) {
      receivedBytes += value;
    }
    onProgress?.({
      modelKey,
      version,
      receivedBytes,
      totalBytes: manifest.totalBytes,
      completedFiles: completed,
      totalFiles: manifest.files.length,
      file,
    });
  };
  /** 有界并发下载队列 */
  const queue = createDownloadQueue({
    concurrency,
    onProgress: (event: DownloadProgress) => {
      received.set(event.id, event.receivedBytes);
      emit(fileById.get(event.id)?.name ?? null);
    },
  });
  /** 全部下载任务 */
  const tasks: DownloadTask[] = manifest.files.map((entry, index) => {
    /** 任务 id */
    const id = `${index}:${entry.name}`;
    fileById.set(id, entry);
    return {
      id,
      url: buildFileUrl(baseUrl, entry.name),
      destPath: path.join(stagingDir, entry.name),
      expectedSha256: entry.sha256,
      maxBytes: entry.bytes,
    };
  });
  /** 首个失败原因 */
  let firstError: unknown = null;
  /** 取消全部任务 */
  const cancelAll = (): void => {
    for (const task of tasks) {
      queue.cancel(task.id);
    }
  };
  if (signal?.aborted) {
    throw new TinyModelDownloadError('cancelled', '下载已取消');
  }
  signal?.addEventListener('abort', cancelAll, { once: true });
  emit(null);
  /** 全部任务承诺 */
  const pending = tasks.map((task) =>
    queue.enqueue(task).then(
      (result) => {
        received.set(task.id, result.bytes);
        completed += 1;
        emit(null);
      },
      (error: unknown) => {
        if (firstError === null) {
          firstError = error;
          cancelAll();
        }
        throw error;
      },
    ),
  );
  try {
    await Promise.allSettled(pending);
  } finally {
    signal?.removeEventListener('abort', cancelAll);
  }
  if (firstError) {
    throw normalizeDownloadError(firstError, signal);
  }
  emit(null);
}
