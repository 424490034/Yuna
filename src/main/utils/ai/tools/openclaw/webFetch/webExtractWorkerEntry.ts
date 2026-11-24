/**
 * webExtractWorkerEntry — web 正文提取 worker 入口（独立线程）
 *
 * 一次启动只处理一个页面；主线程在失败时回退同进程提取，
 * 因此这里不持有跨请求状态，避免旧任务污染新页面。
 */
import { parentPort, workerData } from 'node:worker_threads';

import { runWebExtractTask } from './webExtractTask';
import type { WebExtractWorkerData, WebExtractWorkerMessage } from './webExtractWorkerProtocol';

// worker 端口（非 worker 线程时为 null）
const port = parentPort;

if (!port) {
  throw new Error('webExtractWorkerEntry 必须在 worker_threads 中运行');
}

/**
 * 执行一次提取并回传结果。
 * @param data worker 启动数据
 */
async function handle(data: WebExtractWorkerData): Promise<void> {
  try {
    const result = await runWebExtractTask(data.request);
    const message: WebExtractWorkerMessage = { ok: true, result };
    port?.postMessage(message);
  } catch (error) {
    const message: WebExtractWorkerMessage = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    port?.postMessage(message);
  }
}

void handle(workerData as WebExtractWorkerData);
