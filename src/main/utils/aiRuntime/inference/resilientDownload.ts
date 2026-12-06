// info 统一下载内核
// info 提供镜像回退、自动重试、无数据超时、断点续传与速度/剩余时间估算
// info 同时服务自研 HTTP 下载（OCR / onnxruntime）与 transformers.js 的 env.fetch

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'
import { downloadFetch } from './downloadFetch'
import {
	DownloadCenterAbortedError,
	DownloadCenterUnavailableError,
	aria2DownloadToFile,
} from '../downloadCenter/aria2Download'
import { ensureDownloadCenterReady } from '../downloadCenter/aria2Task'

/** 下载进度 */
export interface DownloadProgressInfo {
  /** 已下载字节（含续传前缀） */
  loaded: number
  /** 文件总字节 */
  total?: number
  /** 百分比 0-100 */
  percent: number
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
}

/** 重试策略 */
export interface RetryPolicy {
  /** 单个镜像最大尝试次数 */
  maxAttempts: number
  /** 首次退避毫秒 */
  baseDelayMs: number
  /** 退避上限毫秒 */
  maxDelayMs: number
  /** 单次尝试无数据超时毫秒 */
  idleTimeoutMs: number
}

/** 默认重试策略 */
export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 5,
  baseDelayMs: 1000,
  maxDelayMs: 16000,
  idleTimeoutMs: 60000,
}

/** 可注入的 fetch 实现 */
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

/** 镜像内容不可用：应立即切换到下一个镜像 */
export class MirrorFallbackError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MirrorFallbackError'
  }
}

/** 外部主动取消下载 */
export class DownloadAbortedError extends Error {
  constructor() {
    super('download cancelled')
    this.name = 'DownloadAbortedError'
  }
}

/** 下载到文件参数 */
export interface DownloadToFileOptions {
  /** 按优先级排列的镜像 URL */
  urls: readonly string[]
  /** 最终落盘路径 */
  dest: string
  /** 外部取消信号 */
  signal?: AbortSignal
  /** 最小合法字节数 */
  minBytes?: number
  /** 进度回调 */
  onProgress?: (progress: DownloadProgressInfo) => void
  /** 重试策略覆盖 */
  policy?: Partial<RetryPolicy>
  /** 注入 fetch（测试用） */
  fetchImpl?: FetchLike
  /** 每次尝试回调，用于上报当前镜像与重试次数 */
  onAttempt?: (info: { url: string; attempt: number; error?: unknown }) => void
  /** 下载来源标识（下载中心徽标） */
  source?: DownloadTaskSourceId
  /** 下载批次元数据 */
  group?: DownloadTaskGroupMeta
  /** 必须经下载中心；不可用时直接失败，不回退直连 */
  requireDownloadCenter?: boolean
}

/** 下载到文件结果 */
export interface DownloadToFileResult {
  /** 成功使用的镜像 URL */
  url: string
  /** 已下载字节 */
  loaded: number
  /** 文件总字节 */
  total?: number
  /** 总尝试次数 */
  attempts: number
}

/** 可续传 fetch 参数 */
export interface ResumableFetchOptions {
  /** 边车文件目录（崩溃/断网后续传） */
  partDir: string
  /** 重试策略覆盖 */
  policy?: Partial<RetryPolicy>
  /** 注入 fetch（测试用） */
  fetchImpl?: FetchLike
  /** 镜像候选解析：给定 URL 返回按优先级排列的等价下载地址 */
  mirrorUrls?: (url: string) => string[]
}

// info 合并默认策略与覆盖值
function normalizePolicy(policy?: Partial<RetryPolicy>): RetryPolicy {
  return { ...DEFAULT_RETRY_POLICY, ...policy }
}

// info 指数退避时长
function backoffDelay(policy: RetryPolicy, attempt: number): number {
  return Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1))
}

// info 可被取消的延时
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DownloadAbortedError())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new DownloadAbortedError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// info 读取文件大小，不存在返回 0
async function fileSize(filePath: string): Promise<number> {
  try {
    const stat = await fs.promises.stat(filePath)
    return stat.isFile() ? stat.size : 0
  } catch {
    return 0
  }
}

// info 解析 Content-Range: bytes 100-999/1000
function parseContentRange(value: string | null): { start: number; end: number; total?: number } | null {
  if (!value) return null
  const match = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(value)
  if (!match) return null
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === '*' ? undefined : Number(match[3]),
  }
}

// info 判断 HTTP 状态是否值得重试
function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500
}

// info 速率采样窗口毫秒
const SPEED_WINDOW_MS = 2000

// info 滑动窗口速率统计
class SpeedMeter {
  private samples: Array<{ at: number; loaded: number }> = []

  // info 采样当前进度
  add(loaded: number): void {
    const now = Date.now()
    this.samples.push({ at: now, loaded })
    const cutoff = now - SPEED_WINDOW_MS
    while (this.samples.length > 1 && this.samples[0].at < cutoff) {
      this.samples.shift()
    }
  }

  // info 计算字节/秒
  bytesPerSecond(): number | undefined {
    if (this.samples.length < 2) return undefined
    const first = this.samples[0]
    const last = this.samples[this.samples.length - 1]
    const seconds = (last.at - first.at) / 1000
    if (seconds <= 0) return undefined
    const delta = last.loaded - first.loaded
    if (delta <= 0) return undefined
    return Math.round(delta / seconds)
  }
}

// info 生成统一进度
function buildProgress(
  loaded: number,
  total: number | undefined,
  meter: SpeedMeter,
): DownloadProgressInfo {
  const bytesPerSecond = meter.bytesPerSecond()
  const percent = total && total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0
  const etaSeconds =
    bytesPerSecond && total && total > loaded
      ? Math.max(0, Math.round((total - loaded) / bytesPerSecond))
      : undefined
  return { loaded, total, percent, bytesPerSecond, etaSeconds }
}

// info 单次请求上下文
interface AttemptContext {
  /** 目标 URL */
  url: string
  /** 边车文件路径 */
  partPath: string
  /** 初始偏移 */
  offset: number
  /** 文件总大小 */
  total?: number
  /** 响应对象 */
  response: Response
  /** 取消控制器 */
  controller: AbortController
  /** 复位无数据超时 */
  touch: () => void
  /** 停止无数据超时 */
  dispose: () => void
}

// info 组合外部信号与内部控制器
function createAttemptSignal(signal: AbortSignal | undefined): {
  controller: AbortController
  detach: () => void
} {
  const controller = new AbortController()
  if (!signal) return { controller, detach: () => undefined }
  if (signal.aborted) {
    controller.abort(signal.reason)
    return { controller, detach: () => undefined }
  }
  const onAbort = (): void => controller.abort(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  return {
    controller,
    detach: () => signal.removeEventListener('abort', onAbort),
  }
}

// info 发起一次请求并准备续传写入
async function openAttempt(options: {
  url: string
  partPath: string
  init?: RequestInit
  signal?: AbortSignal
  policy: RetryPolicy
  fetchImpl: FetchLike
  bodyStarted: boolean
}): Promise<AttemptContext> {
  const { url, partPath, init, signal, policy, fetchImpl, bodyStarted } = options
  const { controller, detach } = createAttemptSignal(signal)
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  const touch = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      controller.abort(new Error('download idle timeout'))
    }, policy.idleTimeoutMs)
  }
  const dispose = (): void => {
    detach()
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
  }

  touch()
  try {
    let offset = await fileSize(partPath)
    const headers = new Headers(init?.headers)
    if (offset > 0) headers.set('Range', `bytes=${offset}-`)
    const response = await fetchImpl(url, { ...init, headers, signal: controller.signal })

    if (!response.ok) {
      if (isRetryableStatus(response.status)) {
        throw new Error(`HTTP ${response.status} for ${url}`)
      }
      throw new MirrorFallbackError(`HTTP ${response.status} for ${url}`)
    }
    if (!response.body) {
      throw new MirrorFallbackError(`empty response body for ${url}`)
    }

    let total: number | undefined
    if (response.status === 206) {
      const range = parseContentRange(response.headers.get('content-range'))
      if (!range || range.start !== offset) {
        await fs.promises.rm(partPath, { force: true })
        throw new Error(`unexpected content range for ${url}`)
      }
      total = range.total
    } else {
      // info 服务端忽略 Range 时从头开始
      if (offset > 0) {
        if (bodyStarted) {
          await fs.promises.rm(partPath, { force: true })
          throw new Error(`mirror does not support range resume for ${url}`)
        }
        offset = 0
        await fs.promises.rm(partPath, { force: true })
      }
      const length = Number(response.headers.get('content-length')) || 0
      total = length > 0 ? offset + length : undefined
    }

    return { url, partPath, offset, total, response, controller, touch, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

// info 流式写入边车文件
async function appendChunk(filePath: string, chunk: Uint8Array): Promise<void> {
  await fs.promises.appendFile(filePath, chunk)
}

// info 把单个镜像的一次尝试写入边车文件
async function attemptOnce(options: {
  url: string
  partPath: string
  signal?: AbortSignal
  minBytes?: number
  onProgress?: (progress: DownloadProgressInfo) => void
  policy: RetryPolicy
  fetchImpl: FetchLike
}): Promise<{ loaded: number; total?: number }> {
  const { url, partPath, signal, minBytes, onProgress, policy, fetchImpl } = options
  const attempt = await openAttempt({ url, partPath, signal, policy, fetchImpl, bodyStarted: false })
  const meter = new SpeedMeter()
  let loaded = attempt.offset
  meter.add(loaded)
  onProgress?.(buildProgress(loaded, attempt.total, meter))

  try {
    const reader = attempt.response.body!.getReader()
    for (;;) {
      attempt.touch()
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.length > 0) {
        // eslint-disable-next-line no-await-in-loop
        await appendChunk(partPath, value)
        loaded += value.length
        meter.add(loaded)
        onProgress?.(buildProgress(loaded, attempt.total, meter))
      }
    }
    attempt.dispose()

    if (minBytes && loaded < minBytes) {
      await fs.promises.rm(partPath, { force: true })
      throw new MirrorFallbackError(`download from ${url} too small (${loaded} bytes)`)
    }
    if (attempt.total !== undefined && loaded < attempt.total) {
      throw new Error(`incomplete download from ${url} (${loaded}/${attempt.total})`)
    }
    return { loaded, total: attempt.total }
  } catch (error) {
    attempt.dispose()
    if (signal?.aborted) {
      await fs.promises.rm(partPath, { force: true })
      throw new DownloadAbortedError()
    }
    throw error
  }
}

/**
 * 按镜像顺序下载文件
 * 同一镜像内自动重试，失败后切换到下一个镜像
 */
export async function downloadToFile(options: DownloadToFileOptions): Promise<DownloadToFileResult> {
  const policy = normalizePolicy(options.policy)
  const fetchImpl = options.fetchImpl ?? downloadFetch
  const partPath = `${options.dest}.part`
  let lastError: unknown
  let attempts = 0

  await fs.promises.mkdir(path.dirname(options.dest), { recursive: true })

  // info 优先走下载中心：任务进度与列表共用 aria2 状态；失败再回退直连
  // info 调用方显式注入 fetch 时（如测试/自定义传输）尊重其链路，不抢占
  // info 仅 Electron 运行时走下载中心，测试/纯 Node 工具进程保持直连
  const inElectron = Boolean((process as unknown as { versions?: { electron?: string } }).versions?.electron)
  if (options.requireDownloadCenter && !inElectron) {
    throw new DownloadCenterUnavailableError('下载中心当前不可用')
  }
  if (!options.fetchImpl && inElectron) try {
    if (options.requireDownloadCenter) {
      await ensureDownloadCenterReady()
    }
    const result = await aria2DownloadToFile({
      urls: options.urls,
      dest: options.dest,
      signal: options.signal,
      minBytes: options.minBytes,
      ...(options.source ? { source: options.source } : {}),
      ...(options.group ? { group: options.group } : {}),
      onProgress: (progress) => {
        options.onProgress?.({
          loaded: progress.loaded,
          total: progress.total,
          percent: progress.percent,
          bytesPerSecond: progress.bytesPerSecond,
          etaSeconds: progress.etaSeconds,
        })
      },
    })
    options.onProgress?.({
      loaded: result.loaded,
      total: result.total,
      percent: 100,
    })
    return { url: result.url, loaded: result.loaded, total: result.total, attempts: 1 }
  } catch (error) {
    if (options.signal?.aborted || error instanceof DownloadCenterAbortedError) {
      throw new DownloadAbortedError()
    }
    // info 必须经下载中心时不再回退直连
    if (options.requireDownloadCenter) {
      throw error instanceof DownloadCenterUnavailableError
        ? error
        : new DownloadCenterUnavailableError(error instanceof Error ? error.message : '下载中心下载失败', { cause: error })
    }
    // info 下载中心不可用或任务失败时继续走原有直连逻辑
  }

  for (const url of options.urls) {
    for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
      attempts += 1
      options.onAttempt?.({ url, attempt })
      try {
        // eslint-disable-next-line no-await-in-loop
        const result = await attemptOnce({
          url,
          partPath,
          signal: options.signal,
          minBytes: options.minBytes,
          onProgress: options.onProgress,
          policy,
          fetchImpl,
        })
        // eslint-disable-next-line no-await-in-loop
        await fs.promises.rename(partPath, options.dest)
        // info 直连兜底成功后清理 aria2 残留控制文件，避免下次续传错配
        await fs.promises.rm(`${options.dest}.aria2`, { force: true })
        options.onProgress?.({
          loaded: result.loaded,
          total: result.total,
          percent: 100,
        })
        return { url, loaded: result.loaded, total: result.total, attempts }
      } catch (error) {
        if (options.signal?.aborted) throw new DownloadAbortedError()
        lastError = error
        options.onAttempt?.({ url, attempt, error })
        if (error instanceof MirrorFallbackError) {
          // eslint-disable-next-line no-await-in-loop
          await fs.promises.rm(partPath, { force: true })
          break
        }
        if (attempt >= policy.maxAttempts) break
        // eslint-disable-next-line no-await-in-loop
        await delay(backoffDelay(policy, attempt), options.signal)
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('download failed')
}

// info URL 转字符串
function toUrlString(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

// info 稳定边车文件名
function partFileName(url: string): string {
  return `${crypto.createHash('sha256').update(url).digest('hex')}.part`
}

/**
 * 创建可续传的 fetch
 * 返回给 transformers.js 使用：响应体在内部自动重试与续传，调用方无感
 */
export function createResumableFetch(options: ResumableFetchOptions): FetchLike {
  const policy = normalizePolicy(options.policy)
  const fetchImpl = options.fetchImpl ?? downloadFetch
  const partDir = options.partDir
  // info 镜像候选解析：返回按优先级排列的等价 URL 列表（默认仅当前 URL）
  const mirrorUrls = options.mirrorUrls ?? ((url: string): string[] => [url])

  return async (input, init) => {
    const url = toUrlString(input as string | URL | Request)
    if (!/^https?:/i.test(url)) return fetchImpl(input, init)

    const signal = init?.signal ?? undefined
    const candidates = mirrorUrls(url)
    const partPath = path.join(partDir, partFileName(candidates[0]))
    await fs.promises.mkdir(partDir, { recursive: true })

    let current = await retryOpen({
      urls: candidates,
      init,
      partPath,
      signal,
      policy,
      fetchImpl,
      bodyStarted: false,
    })
    const emittedPrefix = current.offset === 0
    let offset = current.offset
    let total = current.total
    let attempt = 1

    // info 一次性快照读取边车前缀：此时尚未开始 append，避免与写入并发读到增长中的文件
    // info 前缀读取失败（边车被并发清理等）抛错重开：下一轮 part 已删，从头全量下载保证完整性
    let prefixBuffer: Buffer | null = null
    if (!emittedPrefix) {
      try {
        prefixBuffer = await fs.promises.readFile(partPath)
      } catch {
        await fs.promises.rm(partPath, { force: true })
        throw new Error('resume part missing, restarting download')
      }
    }

    // info 构造无缝续传的响应体
    // info 消费者取消（transformers 跳过已缓存文件等）：中止在途请求并清理边车
    let abortedByConsumer = false
    async function* bodyGenerator(): AsyncGenerator<Uint8Array> {
      if (prefixBuffer) {
        yield new Uint8Array(prefixBuffer)
        prefixBuffer = null
      }

      for (;;) {
        if (abortedByConsumer) return
        try {
          if (!current.response.body) throw new Error(`empty response body for ${url}`)
          const reader = current.response.body.getReader()
          for (;;) {
            current.touch()
            const { done, value } = await reader.read()
            if (done) break
            if (value && value.length > 0) {
              offset += value.length
              await appendChunk(partPath, value)
              yield value
            }
          }
          current.dispose()
          if (total !== undefined && offset < total) {
            throw new Error(`incomplete download from ${url} (${offset}/${total})`)
          }
          await fs.promises.rm(partPath, { force: true })
          // info 成功后顺带清理空边车目录（非空时忽略）
          await fs.promises.rmdir(partDir).catch(() => undefined)
          return
        } catch (error) {
          current.dispose()
          if (signal?.aborted || abortedByConsumer) throw new DownloadAbortedError()
          attempt += 1
          if (attempt > policy.maxAttempts) throw error
          await delay(backoffDelay(policy, attempt), signal)
          current = await retryOpen({
            urls: candidates,
            init,
            partPath,
            signal,
            policy,
            fetchImpl,
            bodyStarted: true,
          })
          offset = current.offset
          total = current.total
        }
      }
    }

    const nodeStream = Readable.from(bodyGenerator())
    // info 消费侧 cancel 传播：中止请求、清边车、终止生成器
    nodeStream.on('close', () => {
      if (nodeStream.readableEnded || nodeStream.errored) return
      abortedByConsumer = true
      current.controller.abort(new Error('consumer cancelled'))
      void fs.promises.rm(partPath, { force: true }).catch(() => undefined)
    })
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>
    const headers = new Headers()
    if (total !== undefined) headers.set('content-length', String(total))
    return new Response(webStream, { status: 200, headers })
  }
}

// info 打开响应并按策略重试（镜像候选间轮换：单候选内重试耗尽后切换下一候选）
async function retryOpen(options: {
  urls: readonly string[]
  init?: RequestInit
  partPath: string
  signal?: AbortSignal
  policy: RetryPolicy
  fetchImpl: FetchLike
  bodyStarted: boolean
}): Promise<AttemptContext> {
  let lastError: unknown
  for (const url of options.urls) {
    for (let attempt = 1; attempt <= options.policy.maxAttempts; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        return await openAttempt({ ...options, url })
      } catch (error) {
        if (options.signal?.aborted) throw new DownloadAbortedError()
        lastError = error
        if (error instanceof MirrorFallbackError) break
        if (attempt >= options.policy.maxAttempts) break
        // eslint-disable-next-line no-await-in-loop
        await delay(backoffDelay(options.policy, attempt), options.signal)
      }
    }
    // info 切换镜像保留边车：同一模型文件的字节在不同镜像间一致，可跨源续传
  }
  throw lastError instanceof Error ? lastError : new Error('download failed')
}

// info 清理某目录下的续传边车
export async function clearResumeParts(partDir: string): Promise<void> {
  await fs.promises.rm(partDir, { recursive: true, force: true })
}

// info 删除单个目标文件及其边车
export async function removeWithPart(dest: string): Promise<void> {
  await Promise.all([
    fs.promises.rm(dest, { force: true }),
    fs.promises.rm(`${dest}.part`, { force: true }),
  ])
}

/**
 * 自包含的可续传 fetch 工厂（供 eval 场景注入）
 * 不依赖任何模块顶层导入，全部通过 require 获取 node 模块；
 * 与本文件核心逻辑保持同一策略：5 次尝试、指数退避、60s 无数据超时、Range 续传
 * @param partDir 续传边车目录（由注入方拼接）
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function workerResumableFetchFactory(): any {
  // info 模块加载依赖 require；eval 注入环境必须提供
  const req = typeof require === 'function' ? require : (id: string): unknown => {
    throw new Error(`require is not available in this context: ${id}`)
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fs = req('node:fs') as any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const path = req('node:path') as any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const crypto = req('node:crypto') as any

  const POLICY = { maxAttempts: 5, baseDelayMs: 1000, maxDelayMs: 16000, idleTimeoutMs: 60000 }

  // info 文件大小，不存在返回 0
  async function fileSize(filePath: string): Promise<number> {
    try {
      const stat = await fs.promises.stat(filePath)
      return stat.isFile() ? stat.size : 0
    } catch {
      return 0
    }
  }

  // info 指数退避延时
  function backoff(attempt: number): number {
    return Math.min(POLICY.maxDelayMs, POLICY.baseDelayMs * 2 ** (attempt - 1))
  }

  // info 可取消延时
  function delay(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new Error('download cancelled'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(), ms)
      signal?.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(new Error('download cancelled'))
      }, { once: true })
    })
  }

  // info 解析 Content-Range
  function parseContentRange(value: string | null): { start: number; total?: number } | null {
    if (!value) return null
    const match = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(value)
    if (!match) return null
    return { start: Number(match[1]), total: match[3] === '*' ? undefined : Number(match[3]) }
  }

  // info 5xx/429/408 可重试
  function retryableStatus(status: number): boolean {
    return status === 408 || status === 429 || status >= 500
  }

  // info 打开一次响应（自动带 Range），返回响应与上下文
  async function openOnce(
    url: string,
    partPath: string,
    signal: AbortSignal | undefined,
    fetchImpl: (input: string, init?: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>,
  ): Promise<{
    response: Response
    offset: number
    total?: number
    touch: () => void
    dispose: () => void
    abort: () => void
  }> {
    const controller = new AbortController()
    if (signal?.aborted) controller.abort(signal.reason)
    const onAbort = (): void => controller.abort(signal?.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
    let idleTimer: ReturnType<typeof setTimeout> | null = null
    const touch = (): void => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => controller.abort(new Error('idle timeout')), POLICY.idleTimeoutMs)
    }
    const dispose = (): void => {
      signal?.removeEventListener('abort', onAbort)
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = null
    }
    const abort = (): void => controller.abort(new Error('consumer cancelled'))
    touch()
    try {
      let offset = await fileSize(partPath)
      const headers: Record<string, string> = {}
      if (offset > 0) headers.Range = `bytes=${offset}-`
      const response = await fetchImpl(url, { headers, signal: controller.signal })
      if (!response.ok) {
        const err = new Error(`HTTP ${response.status} for ${url}`)
        // info 非 5xx/408/429 视为该源不可用
        if (!retryableStatus(response.status)) (err as { nonRetryable?: boolean }).nonRetryable = true
        throw err
      }
      let total: number | undefined
      if (response.status === 206) {
        const range = parseContentRange(response.headers.get('content-range'))
        if (!range || range.start !== offset) throw new Error(`unexpected content range for ${url}`)
        total = range.total
      } else if (offset > 0) {
        // info 服务端忽略 Range：丢弃边车从头开始
        offset = 0
        await fs.promises.rm(partPath, { force: true })
      }
      return { response, offset, total, touch, dispose, abort }
    } catch (error) {
      dispose()
      throw error
    }
  }

  // info 带重试地打开响应
  async function openWithRetry(
    url: string,
    partPath: string,
    signal: AbortSignal | undefined,
    fetchImpl: (input: string, init?: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>,
  ): Promise<{
    response: Response
    offset: number
    total?: number
    touch: () => void
    dispose: () => void
    abort: () => void
  }> {
    let lastError: unknown
    for (let attempt = 1; attempt <= POLICY.maxAttempts; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        return await openOnce(url, partPath, signal, fetchImpl)
      } catch (error) {
        if (signal?.aborted) throw new Error('download cancelled')
        lastError = error
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if ((error as { nonRetryable?: boolean })?.nonRetryable) throw error
        if (attempt >= POLICY.maxAttempts) break
        // eslint-disable-next-line no-await-in-loop
        await delay(backoff(attempt), signal)
      }
    }
    throw lastError instanceof Error ? lastError : new Error('download failed')
  }

  /**
   * 构造可续传 fetch
   * 响应体在内部自动重试并续传，调用方（transformers.js）无感
   * @param partDir 续传边车目录
   */
  return function resumableFetch(
    partDir: string,
    injectedFetch?: (input: string | URL, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>,
  ): (input: string | URL, init?: { signal?: AbortSignal }) => Promise<Response> {
    const signalOf = (init?: { signal?: AbortSignal }): AbortSignal | undefined => init?.signal
    // info 优先使用 Worker 注入的带代理 fetch（npm undici），否则回落全局 fetch
    const requestFetch: (
      input: string | URL,
      init?: { headers?: Record<string, string>; signal?: AbortSignal },
    ) => Promise<Response> =
      typeof injectedFetch === 'function' ? injectedFetch : fetch

    return async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : String(input)
      if (!/^https?:/i.test(url)) return requestFetch(input, init)

      const signal = signalOf(init)
      const partPath = path.join(partDir, `${crypto.createHash('sha256').update(url).digest('hex')}.part`)
      await fs.promises.mkdir(partDir, { recursive: true })

      return new Promise<Response>((resolve, reject) => {
        void (async () => {
          try {
            const probe = await openWithRetry(url, partPath, signal, requestFetch)
            const headers: Record<string, string> = {}
            if (probe.total !== undefined) headers['content-length'] = String(probe.total)
            // info 一次性快照读取边车前缀：尚未开始 append，避免读到增长中的文件导致重复字节
            // info 前缀读取失败（边车被并发清理等）抛错重开：下一轮 part 已删，从头全量下载保证完整性
            let prefixBytes: Buffer | null = null
            if (probe.offset > 0) {
              try {
                prefixBytes = await fs.promises.readFile(partPath)
              } catch {
                await fs.promises.rm(partPath, { force: true })
                throw new Error('resume part missing, restarting download')
              }
            }
            // info 消费者取消标记：cancel 回调置位，循环感知后立即终止
            let abortedByConsumer = false
            // info 当前在途请求上下文，供 cancel 回调硬中止在途 fetch
            let activeAttempt: { abort: () => void } | null = null
            const stream = new ReadableStream<Uint8Array>({
              async start(controller) {
                void (async () => {
                  try {
                    let offset = probe.offset
                    let total = probe.total
                    let attempt = 1
                    let current = probe

                    // info 先吐出历史边车内容，保证调用方拿到完整字节流
                    if (prefixBytes) {
                      controller.enqueue(new Uint8Array(prefixBytes))
                    }

                    for (;;) {
                      if (abortedByConsumer) return
                      activeAttempt = current
                      try {
                        if (!current.response.body) throw new Error(`empty response body for ${url}`)
                        const reader = current.response.body.getReader()
                        for (;;) {
                          current.touch()
                          const { done, value } = await reader.read()
                          if (done) break
                          if (value && value.length > 0) {
                            offset += value.length
                            // eslint-disable-next-line no-await-in-loop
                            await fs.promises.appendFile(partPath, value)
                            controller.enqueue(value)
                          }
                        }
                        current.dispose()
                        if (total !== undefined && offset < total) {
                          throw new Error(`incomplete download (${offset}/${total})`)
                        }
                        // eslint-disable-next-line no-await-in-loop
                        await fs.promises.rm(partPath, { force: true })
                        // info 成功后顺带清理空边车目录（非空时忽略）
                        void fs.promises.rmdir(partDir).catch(() => undefined)
                        controller.close()
                        return
                      } catch (error) {
                        current.dispose()
                        if (signal?.aborted) throw new Error('download cancelled')
                        attempt += 1
                        if (attempt > POLICY.maxAttempts) throw error
                        // eslint-disable-next-line no-await-in-loop
                        await delay(backoff(attempt), signal)
                        current = await openWithRetry(url, partPath, signal, requestFetch)
                        offset = current.offset
                        total = current.total
                      }
                    }
                  } catch (error) {
                    controller.error(error)
                  }
                })()
              },
              // info 消费者取消（如 transformers 跳过已缓存文件）：中止在途请求并清理边车
              cancel() {
                abortedByConsumer = true
                activeAttempt?.abort()
                void fs.promises.rm(partPath, { force: true }).catch(() => undefined)
              },
            })
            resolve(new Response(stream, { status: 200, headers }))
          } catch (error) {
            reject(error)
          }
        })()
      })
    }
  }
}

// info 导出内部类型，便于测试与上层复用
export type { NodeWebReadableStream }
