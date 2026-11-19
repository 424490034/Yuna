// info 单文件 HTTP 下载：流式写入 .part、断点续传、大小限制与 SHA-256 校验

import { createHash, type Hash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'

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

/** 将已有分片喂入哈希 */
async function hashFile(filePath: string, hash: Hash): Promise<void> {
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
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

/** 上报下载进度 */
function report(progress: {
  task: DownloadTask
  destPath: string
  received: number
  total: number | null
  resumed: boolean
  onProgress?: (progress: DownloadProgress) => void
}): void {
  progress.onProgress?.({
    id: progress.task.id,
    url: progress.task.url,
    destPath: progress.destPath,
    receivedBytes: progress.received,
    totalBytes: progress.total,
    resumed: progress.resumed,
  })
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
  const hash = createHash('sha256')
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
    if (startOffset > 0) {
      await hashFile(partPath, hash)
    }
    handle = await fs.open(partPath, startOffset > 0 ? 'a' : 'w')
    let received = startOffset
    report({ task, destPath, received, total: totalBytes, resumed, onProgress: options.onProgress })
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
        hash.update(buffer)
        await handle.write(buffer)
        report({ task, destPath, received, total: totalBytes, resumed, onProgress: options.onProgress })
      }
    }
    if (totalBytes !== null && received !== totalBytes) {
      throw new DownloadError('network-error', task.id, `下载不完整（${received}/${totalBytes}）`)
    }
    await handle.close()
    handle = null
    const sha256 = hash.digest('hex')
    if (task.expectedSha256 && task.expectedSha256.toLowerCase() !== sha256) {
      throw new DownloadError('checksum-mismatch', task.id, 'SHA-256 校验失败')
    }
    await fs.rename(partPath, destPath)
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
    external?.removeEventListener('abort', forwardAbort)
  }
}
