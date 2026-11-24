// info ZIP 解包 worker 协议：入口产物名与启动/回传消息

import type { ZipExtractResult } from './zipExtractorCore';

/** worker 入口产物文件名（与主进程产物同目录） */
export const ZIP_EXTRACT_WORKER_ENTRY_FILE = 'zipExtractWorkerEntry.js';

/** 达到该字节数才切到 worker（小归档同进程更快） */
export const ZIP_EXTRACT_WORKER_THRESHOLD_BYTES = 4 * 1024 * 1024;

/** worker 启动数据 */
export interface ZipExtractWorkerData {
  /** 归档路径 */
  archivePath: string;
  /** 目标目录 */
  destDir: string;
}

/** worker 回传消息 */
export type ZipExtractWorkerMessage =
  | { ok: true; result: ZipExtractResult }
  | { ok: false; error: string };
