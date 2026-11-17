/**
 * subagentWorkerEntryPath — 子代理 worker 入口脚本路径解析
 *
 * 开发态主进程入口位于 chunks 子目录，生产打包位于 main 根目录：两处依次探测。
 */

import path from 'node:path';
import { existsSync } from 'node:fs';

/** worker 入口产物文件名（主进程 bundle 同目录） */
const SUBAGENT_WORKER_ENTRY_FILE = 'subagentWorkerEntry.js';

/** 解析 worker 入口路径（主进程产物目录） */
export function resolveSubagentWorkerEntryPath(): string {
  return resolveSubagentWorkerEntryPathFrom(__dirname);
}

/** 从指定主进程产物目录解析 worker 入口（存在性判定可注入，便于测试） */
export function resolveSubagentWorkerEntryPathFrom(
  baseDir: string,
  exists: (candidate: string) => boolean = existsSync,
): string {
  const direct = path.join(baseDir, SUBAGENT_WORKER_ENTRY_FILE);
  if (exists(direct)) {
    return direct;
  }
  const parent = path.join(baseDir, '..', SUBAGENT_WORKER_ENTRY_FILE);
  return exists(parent) ? parent : direct;
}
