// info 下载摘要 worker 入口：一次启动只计算一个文件，结果通过消息回传

import { parentPort, workerData } from 'node:worker_threads'

import { hashFileSha256Inline, type DownloadHashWorkerData, type DownloadHashWorkerMessage } from './downloadHashCore'

/** worker 端口（非 worker 线程时为 null） */
const port = parentPort

if (!port) {
  throw new Error('downloadHashWorkerEntry 必须在 worker_threads 中运行')
}

/**
 * 计算一次文件摘要并回传。
 * @param data worker 启动数据
 */
async function handle(data: DownloadHashWorkerData): Promise<void> {
  try {
    /** 文件摘要 */
    const digest = await hashFileSha256Inline(data.filePath)
    port?.postMessage({ ok: true, digest } satisfies DownloadHashWorkerMessage)
  } catch (error) {
    port?.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies DownloadHashWorkerMessage)
  }
}

void handle(workerData as DownloadHashWorkerData)
