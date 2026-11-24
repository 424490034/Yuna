// info 下载摘要 worker 客户端：大文件走独立线程，入口缺失/线程失败回退内联计算

import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import {
  DOWNLOAD_HASH_WORKER_ENTRY_FILE,
  HASH_WORKER_THRESHOLD_BYTES,
  hashFileSha256Inline,
  type DownloadHashWorkerData,
  type DownloadHashWorkerMessage,
} from './downloadHashCore'

/** 测试注入的 worker 入口路径（null 恢复默认产物解析） */
let workerEntryOverride: string | null = null

/** worker 是否已判定不可用（首次失败后回退内联） */
let workerUnavailable = false

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveDownloadHashWorkerEntryPath(): string | null {
  // info 测试注入优先：直接使用指定入口（存在即用）
  if (workerEntryOverride && existsSync(workerEntryOverride)) {
    return workerEntryOverride
  }
  /** 同目录产物 */
  const direct = path.join(__dirname, DOWNLOAD_HASH_WORKER_ENTRY_FILE)
  if (existsSync(direct)) {
    return direct
  }
  /** 上一级产物 */
  const parent = path.join(__dirname, '..', DOWNLOAD_HASH_WORKER_ENTRY_FILE)
  return existsSync(parent) ? parent : null
}

/** 线程内计算（动态引入 node:worker_threads，避免非主进程环境加载线程依赖） */
async function runOnWorker(entry: string, data: DownloadHashWorkerData): Promise<string> {
  const { Worker } = await import('node:worker_threads')
  return new Promise<string>((resolve, reject) => {
    /** 独立线程 */
    const worker = new Worker(entry, { workerData: data })
    /** 是否已结算 */
    let settled = false
    /** 结算并终止线程 */
    const settle = (fn: () => void): void => {
      if (settled) {
        return
      }
      settled = true
      void worker.terminate().catch(() => undefined)
      fn()
    }
    worker.once('message', (message: DownloadHashWorkerMessage) => {
      if (message.ok) {
        settle(() => resolve(message.digest))
        return
      }
      settle(() => reject(new Error(message.error)))
    })
    worker.once('error', (error) => settle(() => reject(error)))
    worker.once('exit', (code) => {
      if (!settled) {
        settle(() => reject(new Error(`download hash worker 退出，code=${code}`)))
      }
    })
  })
}

/**
 * 计算文件 SHA-256：达到阈值走 worker，小文件/线程不可用回退内联流式。
 * @param filePath 待计算文件
 * @returns 小写十六进制摘要
 */
export async function hashFileSha256OffMain(filePath: string): Promise<string> {
  /** 内联回退 */
  const inline = (): Promise<string> => hashFileSha256Inline(filePath)
  if (workerUnavailable) {
    return inline()
  }
  /** 文件大小 */
  let size = 0
  try {
    size = (await stat(filePath)).size
  } catch {
    return inline()
  }
  if (size < HASH_WORKER_THRESHOLD_BYTES) {
    return inline()
  }
  /** worker 入口 */
  const entry = resolveDownloadHashWorkerEntryPath()
  if (!entry) {
    return inline()
  }
  try {
    return await runOnWorker(entry, { filePath })
  } catch {
    // info 线程失败（产物缺失/模块损坏）后永久回退内联，避免反复拉起崩溃线程
    workerUnavailable = true
    return inline()
  }
}

/** 测试注入 worker 入口（null 恢复默认产物解析并复位可用标记） */
export function overrideDownloadHashWorkerEntryForTest(entry: string | null): void {
  workerEntryOverride = entry
  workerUnavailable = false
}
