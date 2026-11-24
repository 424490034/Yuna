// info 下载摘要公共核心：阈值、内联流式计算与 worker 消息契约

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

/** 达到该字节数才切到 worker（小文件同进程更快） */
export const HASH_WORKER_THRESHOLD_BYTES = 1024 * 1024

/** worker 入口产物文件名（与主进程产物同目录） */
export const DOWNLOAD_HASH_WORKER_ENTRY_FILE = 'downloadHashWorkerEntry.js'

/** worker 启动数据 */
export interface DownloadHashWorkerData {
  /** 待计算摘要的文件路径 */
  filePath: string
}

/** worker 回传消息 */
export type DownloadHashWorkerMessage =
  | { ok: true; digest: string }
  | { ok: false; error: string }

/** 内联流式计算文件 SHA-256（小写十六进制） */
export async function hashFileSha256Inline(filePath: string): Promise<string> {
  /** 摘要器 */
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest('hex')
}
