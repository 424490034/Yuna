/**
 * 会话归档压缩与摘要核心
 *
 * 口径：
 * - 压缩/摘要全程流式处理，内存占用与归档体积无关（不再整块读入）；
 * - 大归档优先在 worker 线程执行，线程不可用或失败时回退主线程流式管道（功能等价）；
 * - 摘要为压缩产物的 sha256，供导出结果回传与完整性校验。
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

import { createSessionMaintenanceQueue } from './sessionMaintenanceQueue';

/** 归档压缩后台队列：同一目标串行、全局并发有界，避免压缩风暴 */
const archiveCompressionQueue = createSessionMaintenanceQueue();

/** worker 压缩入口源码（eval 加载，无需独立产物文件） */
const COMPRESS_WORKER_SOURCE = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { createReadStream, createWriteStream, statSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { createGzip } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const run = async () => {
  await pipeline(
    createReadStream(workerData.sourceFile),
    createGzip(),
    createWriteStream(workerData.targetFile)
  );
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(workerData.targetFile);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  parentPort.postMessage({
    ok: true,
    sha256: hash.digest('hex'),
    bytes: statSync(workerData.targetFile).size
  });
};
run().catch((error) => {
  parentPort.postMessage({
    ok: false,
    error: error && error.message ? error.message : String(error)
  });
});
`;

/** worker 压缩默认超时（毫秒；超时即终止线程并回退流式） */
const DEFAULT_WORKER_TIMEOUT_MS = 60_000;

/** 压缩结果（含摘要） */
export interface ArchiveCompressionResult {
  // info 压缩产物 sha256 摘要
  sha256: string;
  // info 压缩产物字节数
  bytes: number;
  // info 是否由 worker 线程执行
  usedWorker: boolean;
}

/** worker 载荷 */
export interface ArchiveCompressionWorkerPayload {
  // info 待压缩源文件
  sourceFile: string;
  // info 压缩目标文件
  targetFile: string;
}

/** 压缩入参 */
export interface CompressArchiveInput {
  // info 待压缩源文件
  sourceFile: string;
  // info 压缩目标文件
  targetFile: string;
  // info 是否启用 worker（缺省启用；失败回退流式）
  useWorker?: boolean;
  // info worker 超时（毫秒）
  workerTimeoutMs?: number;
  // info 测试注入 worker 工厂（缺省用 eval 源码创建）
  workerFactory?: (payload: ArchiveCompressionWorkerPayload) => import('node:worker_threads').Worker;
  // info 取消信号（关闭/切换时中止排队或执行中的压缩）
  signal?: AbortSignal;
}

// info 取正整数值（非法回退默认）
function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

/**
 * 流式计算文件 sha256（常量内存）。
 * @param filePath 目标文件
 * @returns 十六进制摘要
 */
export async function sha256OfFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

// info 主线程流式压缩（worker 不可用时的等价回退）
async function compressWithStream(input: CompressArchiveInput): Promise<ArchiveCompressionResult> {
  await pipeline(createReadStream(input.sourceFile), createGzip(), createWriteStream(input.targetFile));
  const sha256 = await sha256OfFile(input.targetFile);
  const { size } = await fs.stat(input.targetFile);
  return { sha256, bytes: size, usedWorker: false };
}

// info worker 线程压缩（含超时兜底与终止）
async function compressWithWorker(input: CompressArchiveInput): Promise<ArchiveCompressionResult> {
  const payload: ArchiveCompressionWorkerPayload = {
    sourceFile: input.sourceFile,
    targetFile: input.targetFile,
  };
  const worker = input.workerFactory
    ? input.workerFactory(payload)
    : await (async () => {
        const { Worker } = await import('node:worker_threads');
        return new Worker(COMPRESS_WORKER_SOURCE, { eval: true, workerData: payload });
      })();
  const timeoutMs = positiveInt(input.workerTimeoutMs, DEFAULT_WORKER_TIMEOUT_MS);
  return new Promise<ArchiveCompressionResult>((resolve, reject) => {
    // info 是否已结算（防 message/error/exit 多次触发）
    let settled = false;
    // info 超时计时器
    let timer: NodeJS.Timeout | null = null;
    // info 结算并终止线程
    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void worker.terminate().catch(() => undefined);
      action();
    };
    timer = setTimeout(() => {
      finish(() => reject(new Error('archive compress worker timeout')));
    }, timeoutMs);
    timer.unref?.();
    worker.once('message', (message: unknown) => {
      const result = message as { ok?: boolean; sha256?: string; bytes?: number; error?: string };
      if (result.ok === true && typeof result.sha256 === 'string' && typeof result.bytes === 'number') {
        const sha256 = result.sha256;
        const bytes = result.bytes;
        finish(() => resolve({ sha256, bytes, usedWorker: true }));
        return;
      }
      finish(() => reject(new Error(result.error ?? 'archive compress worker failed')));
    });
    worker.once('error', (error: Error) => {
      finish(() => reject(error));
    });
    worker.once('exit', (code: number) => {
      finish(() => reject(new Error(`archive compress worker exited code=${code}`)));
    });
  });
}

/** 执行一次压缩：worker 优先，失败回退主线程流式 */
async function executeArchiveCompression(input: CompressArchiveInput): Promise<ArchiveCompressionResult> {
  if (input.useWorker !== false) {
    try {
      return await compressWithWorker(input);
    } catch {
      // info 线程失败（超时/入口缺失/运行异常）：清理可能残留的目标文件后回退流式
      await fs.rm(input.targetFile, { force: true }).catch(() => undefined);
    }
  }
  return compressWithStream(input);
}

/**
 * 压缩归档文件并计算摘要：worker 优先，失败回退主线程流式。
 *
 * 压缩任务进入后台队列：同一目标文件串行执行，全局并发受上限约束，
 * 关闭/切换时可通过 signal 取消排队任务。
 *
 * @param input 源文件、目标文件与执行选项
 * @returns 摘要与字节数
 */
export async function compressArchive(input: CompressArchiveInput): Promise<ArchiveCompressionResult> {
  return archiveCompressionQueue.schedule(
    input.targetFile,
    () => executeArchiveCompression(input),
    input.signal,
  );
}
