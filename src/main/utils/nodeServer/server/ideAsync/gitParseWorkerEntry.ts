/**
 * gitParseWorkerEntry — Git 状态解析 worker 入口（独立线程）。
 *
 * 一次启动只处理一次解析；主线程在失败时回退同进程解析，
 * 因此这里不持有跨请求状态，避免旧任务污染新查询。
 */

import { parentPort, workerData } from 'node:worker_threads';

import { parseGitStatusAggregateZ } from './gitStatusZCore';
import type { GitParseWorkerData, GitParseWorkerMessage } from './gitParseWorkerProtocol';

/** worker 端口（非 worker 线程时为 null） */
const port = parentPort;

if (!port) {
  throw new Error('gitParseWorkerEntry 必须在 worker_threads 中运行');
}

/**
 * 解析一次并回传结果。
 * @param data worker 启动数据
 */
function handle(data: GitParseWorkerData): void {
  try {
    const message: GitParseWorkerMessage = {
      ok: true,
      result: parseGitStatusAggregateZ(data.stdout, data.root, data.topLevel),
    };
    port?.postMessage(message);
  } catch (error) {
    const message: GitParseWorkerMessage = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    port?.postMessage(message);
  }
}

handle(workerData as GitParseWorkerData);
