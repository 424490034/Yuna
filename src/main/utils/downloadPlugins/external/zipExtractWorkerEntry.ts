// info ZIP 解包 worker 入口：一次启动只处理一个归档，结果通过消息回传

import { parentPort, workerData } from 'node:worker_threads';
import {
  extractZipInline,
  type ZipExtractResult,
} from './zipExtractorCore';
import type {
  ZipExtractWorkerData,
  ZipExtractWorkerMessage,
} from './zipExtractWorkerProtocol';

/** worker 端口（非 worker 线程时为 null） */
const port = parentPort;

if (!port) {
  throw new Error('zipExtractWorkerEntry 必须在 worker_threads 中运行');
}

/**
 * 解包一次并回传结果。
 * @param data worker 启动数据
 */
async function handle(data: ZipExtractWorkerData): Promise<void> {
  try {
    const result: ZipExtractResult = await extractZipInline(data.archivePath, data.destDir);
    port?.postMessage({ ok: true, result } satisfies ZipExtractWorkerMessage);
  } catch (error) {
    port?.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies ZipExtractWorkerMessage);
  }
}

void handle(workerData as ZipExtractWorkerData);
