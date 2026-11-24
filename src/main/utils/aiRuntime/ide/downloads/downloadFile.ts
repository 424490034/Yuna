// info 单文件 HTTP 下载：流式写入 .part、断点续传、大小限制与 SHA-256 校验

import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'

import { hashFileSha256OffMain } from './downloadHashWorkerClient'
import { createProgressThrottle } from './downloadProgressThrottle'
import {
  DEFAULT_DOWNLOAD_TIMEOUT_MS,
  DEFAULT_MAX_DOWNLOAD_BYTES,
  DownloadError,
  type DownloadErrorCode,
  type DownloadFileOptions,
  type DownloadProgress,
  type DownloadResult,
  type DownloadTask,
} from './downloadTypes'

/** 进度上报最小间隔（毫秒）：窗口内只保留最新值，完成态强制刷新 */
const PROGRESS_REPORT_INTERVAL_MS = 150

/** 将任意异常归一化为下载错误 */
function normalizeError(error: unknown, id: string, fallback: DownloadErrorCode): DownloadError {
  if (error instanceof DownloadError) {
    return error
  }
  return new DownloadError(fallback, id, error instanceof Error ? error.message : String(error))
}

/** 删除文件（不存在时忽略） */
async function removeFile(filePath: string): Promise<void> {
  await fs.rm(filePath, { force: true }).catch(() => undefined)
}

/** 读取文件大小（不存在返回 0） */
async function readSize(filePath: string): Promise<number> {
  try {
    return (await fs.stat(filePath)).size
  } catch {
    return 0
  }
}

/** 从 Content-Range 解析总字节数 */
function parseRangeTotal(value: string | null): number | null {
  if (!value) {
    return null
  }
  const match = /\/(\d+)\s*$/.exec(value)
  return match ? Number(match[1]) : null
}

/** 下载单个文件到目标路径（先写 .part 再原子重命名） */
export async function downloadFile(
  task: DownloadTask,
  options: DownloadFileOptions = {},
): Promise<DownloadResult> {
  const destPath = path.resolve(task.destPath)
  const partPath = `${destPath}.part`
  const maxBytes = task.maxBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES
  const timeoutMs = task.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS
  const controller = new AbortController()
  const external = options.signal
  /** 将外部取消转发到内部控制器 */
  const forwardAbort = (): void => {
    controller.abort(external?.reason ?? new DownloadError('cancelled', task.id, '下载已取消'))
  }
  if (external?.aborted) {
    forwardAbort()
  } else {
    external?.addEventListener('abort', forwardAbort, { once: true })
  }
  const timer = setTimeout(
    () => controller.abort(new DownloadError('timeout', task.id, `下载超时（${timeoutMs}ms）`)),
    timeoutMs,
  )
  /** 新下载时的流式摘要（续传改为完成后在 worker 内统一计算，避免主线程整读分片） */
  const hash = createHash('sha256')
  /** 续传标记：为真时最终摘要由完成后的一次性计算得出 */
  let resumeDigest = false
  /** 进度节流器：窗口内合并，完成态强制刷新 */
  const progress = createProgressThrottle<DownloadProgress>({
    intervalMs: PROGRESS_REPORT_INTERVAL_MS,
    onEmit: (event) => options.onProgress?.(event),
  })
  /** 提交一次进度（最终值统一走 flushFinal） */
  const report = (
    received: number,
    total: number | null,
    resumed: boolean,
  ): void => {
    progress.next({
      id: task.id,
      url: task.url,
      destPath,
      receivedBytes: received,
      totalBytes: total,
      resumed,
    })
  }
  let handle: fs.FileHandle | null = null
  try {
    await fs.mkdir(path.dirname(destPath), { recursive: true })
    const existing = await readSize(partPath)
    if (existing > maxBytes) {
      await removeFile(partPath)
      throw new DownloadError('size-limit', task.id, `已有分片超过上限（${existing} > ${maxBytes}）`)
    }
    const canResume = task.resume !== false && existing > 0
    const headers: Record<string, string> = { ...task.headers }
    if (canResume) {
      headers.Range = `bytes=${existing}-`
    }
    const response = await fetch(task.url, { headers, signal: controller.signal, redirect: 'follow' })
    if (!response.ok) {
      throw new DownloadError('http-error', task.id, `HTTP ${response.status}`)
    }
    const resumed = canResume && response.status === 206
    const startOffset = resumed ? existing : 0
    if (!resumed && existing > 0) {
      await removeFile(partPath)
    }
    const contentLength = Number(response.headers.get('content-length') ?? '0')
    const totalBytes =
      response.status === 206
        ? parseRangeTotal(response.headers.get('content-range')) ?? startOffset + contentLength
        : contentLength > 0
          ? contentLength
          : null
    if (totalBytes !== null && totalBytes > maxBytes) {
      await removeFile(partPath)
      throw new DownloadError('size-limit', task.id, `下载内容超过上限（${totalBytes} > ${maxBytes}）`)
    }
    resumeDigest = startOffset > 0
    handle = await fs.open(partPath, startOffset > 0 ? 'a' : 'w')
    let received = startOffset
    report(received, totalBytes, resumed)
    if (response.body) {
      const stream = Readable.fromWeb(
        response.body as unknown as import('node:stream/web').ReadableStream,
      )
      for await (const chunk of stream) {
        const buffer: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
        received += buffer.length
        if (received > maxBytes) {
          throw new DownloadError('size-limit', task.id, `下载内容超过上限（${received} > ${maxBytes}）`)
        }
        // info 续传时保留旧分片，摘要改由完成后统一计算，避免主线程重读整段旧数据
        if (!resumeDigest) {
          hash.update(buffer)
        }
        await handle.write(buffer)
        report(received, totalBytes, resumed)
      }
    }
    if (totalBytes !== null && received !== totalBytes) {
      throw new DownloadError('network-error', task.id, `下载不完整（${received}/${totalBytes}）`)
    }
    await handle.close()
    handle = null
    /** 最终文件摘要（续传在 worker 内计算，小文件回退内联） */
    const sha256 = resumeDigest ? await hashFileSha256OffMain(partPath) : hash.digest('hex')
    if (task.expectedSha256 && task.expectedSha256.toLowerCase() !== sha256) {
      throw new DownloadError('checksum-mismatch', task.id, 'SHA-256 校验失败')
    }
    await fs.rename(partPath, destPath)
    // info 完成态不受节流窗口影响，必须输出最终字节数
    progress.flushFinal({
      id: task.id,
      url: task.url,
      destPath,
      receivedBytes: received,
      totalBytes,
      resumed,
    })
    return { id: task.id, url: task.url, destPath, bytes: received, resumed, sha256 }
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined)
    }
    await removeFile(partPath)
    if (controller.signal.aborted && controller.signal.reason instanceof DownloadError) {
      throw controller.signal.reason
    }
    throw normalizeError(error, task.id, 'network-error')
  } finally {
    clearTimeout(timer)
    // info 取消/失败时丢弃待发进度，避免结算后继续上报
    progress.dispose()
    external?.removeEventListener('abort', forwardAbort)
  }
}
