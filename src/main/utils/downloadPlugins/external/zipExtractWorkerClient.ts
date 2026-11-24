// info ZIP 解包 worker 客户端：大归档走独立线程，入口缺失/线程失败回退内联流式解包

import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { extractZipInline, type ZipExtractResult } from './zipExtractorCore';
import {
  ZIP_EXTRACT_WORKER_ENTRY_FILE,
  ZIP_EXTRACT_WORKER_THRESHOLD_BYTES,
  type ZipExtractWorkerData,
  type ZipExtractWorkerMessage,
} from './zipExtractWorkerProtocol';

/** 测试注入的 worker 入口路径（null 恢复默认产物解析） */
let workerEntryOverride: string | null = null;

/** worker 是否已判定不可用（首次失败后回退内联） */
let workerUnavailable = false;

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveZipExtractWorkerEntryPath(): string | null {
  // info 测试注入优先：直接使用指定入口（存在即用）
  if (workerEntryOverride && existsSync(workerEntryOverride)) {
    return workerEntryOverride;
  }
  const direct = path.join(__dirname, ZIP_EXTRACT_WORKER_ENTRY_FILE);
  if (existsSync(direct)) {
    return direct;
  }
  const parent = path.join(__dirname, '..', ZIP_EXTRACT_WORKER_ENTRY_FILE);
  return existsSync(parent) ? parent : null;
}

/** 线程内解包（动态引入 node:worker_threads，避免非主进程环境加载线程依赖） */
async function runOnWorker(entry: string, data: ZipExtractWorkerData): Promise<ZipExtractResult> {
  const { Worker } = await import('node:worker_threads');
  return new Promise<ZipExtractResult>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: data });
    /** 是否已结算 */
    let settled = false;
    /** 结算并终止线程 */
    const settle = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      void worker.terminate().catch(() => undefined);
      fn();
    };
    worker.once('message', (message: ZipExtractWorkerMessage) => {
      if (message.ok) {
        settle(() => resolve(message.result));
        return;
      }
      settle(() => reject(new Error(message.error)));
    });
    worker.once('error', (error) => settle(() => reject(error)));
    worker.once('exit', (code) => {
      if (!settled) {
        settle(() => reject(new Error(`zip extract worker 退出，code=${code}`)));
      }
    });
  });
}

/**
 * 解包 ZIP：大归档走 worker，小归档/线程不可用回退内联流式。
 * @param archivePath 归档路径
 * @param destDir 目标目录
 * @returns 条目数与解压后总字节数
 */
export async function extractZipOffMain(
  archivePath: string,
  destDir: string,
): Promise<ZipExtractResult> {
  /** 内联回退 */
  const inline = (): Promise<ZipExtractResult> => extractZipInline(archivePath, destDir);
  if (workerUnavailable) {
    return inline();
  }
  /** 归档大小 */
  let size = 0;
  try {
    size = (await stat(archivePath)).size;
  } catch {
    return inline();
  }
  if (size < ZIP_EXTRACT_WORKER_THRESHOLD_BYTES) {
    return inline();
  }
  const entry = resolveZipExtractWorkerEntryPath();
  if (!entry) {
    return inline();
  }
  try {
    return await runOnWorker(entry, { archivePath, destDir });
  } catch {
    // info 线程失败后永久回退内联，避免反复拉起崩溃线程
    workerUnavailable = true;
    return inline();
  }
}

/** 测试注入 worker 入口（null 恢复默认产物解析并复位可用标记） */
export function overrideZipExtractWorkerEntryForTest(entry: string | null): void {
  workerEntryOverride = entry;
  workerUnavailable = false;
}
