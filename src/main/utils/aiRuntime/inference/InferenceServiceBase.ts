import { Worker } from 'node:worker_threads'

import { app } from 'electron'
import PQueue from 'p-queue'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'
import type { InferenceRequest, InferenceResponse, InferenceProgressMessage } from './inferenceProtocol'
import { inferenceWorkerSource } from './inferenceWorkerSource'
import { resolveDownloadProxy } from '../core/downloadProxyStore'
import { aiLogger } from '../../logger'

// Worker 空闲 60 秒后自动释放
const INFERENCE_WORKER_IDLE_TIMEOUT_MS = 60 * 1000

// 推理进度
export interface InferenceProgress {
  status: string
  file?: string
  loaded?: number
  total?: number
  progress?: number
}

// Worker 结果
interface InferenceResult {
  embeddings?: number[][] | null
  text?: string | null
  lines?: import('./inferenceProtocol').OcrTextLine[] | null
  tokenCounts?: number[] | null
}

// 待处理请求
interface Pending {
  resolve: (result: InferenceResult) => void
  reject: (err: Error) => void
  onProgress?: (p: InferenceProgress) => void
  cleanup: () => void
}

// 分布式 Omit 类型
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/**
 * Worker 推理基类
 * 每个实例拥有独立 Worker（embedding 和 OCR 各自独立）
 * 懒启动：首次 send() 时创建
 * 60s 空闲自动释放
 * p-queue 并发1：一次只处理一个请求
 */
export abstract class InferenceServiceBase {
  private worker: Worker | null = null
  private readonly pending = new Map<string, Pending>()
  private readonly queue = new PQueue({ concurrency: 1 })
  private idSeq = 0
  private idleReleaseTimer: NodeJS.Timeout | null = null
  private closing = false

  protected constructor(private readonly kind: string) {}

  // 确保 Worker 已启动
  private ensureWorker(): Worker {
    if (this.closing) {
      throw new Error('inference host is shutting down')
    }
    if (this.worker) return this.worker

    // Intel Mac 不支持
    if (process.platform === 'darwin' && process.arch === 'x64') {
      throw new Error(
        'Local model inference is not supported on Intel Mac (darwin x64) — onnxruntime-node ships no darwin-x64 binding.',
      )
    }

    const worker = new Worker(inferenceWorkerSource, { eval: true })
    worker.unref()
    worker.on('message', (msg: InferenceResponse) => this.handleMessage(msg))
    worker.on('error', (err) => {
      if (this.worker !== worker) return
      this.worker = null
      this.failAll(err instanceof Error ? err : new Error(String(err)))
    })
    worker.on('exit', (code) => {
      if (this.worker !== worker) return
      this.worker = null
      if (code !== 0) {
        aiLogger.error(`[InferenceService:${this.kind}] inference worker exited abnormally`, new Error(`exit code ${code}`))
      }
      this.failAll(new Error(`inference worker exited unexpectedly (code ${code})`))
    })

    // 发送初始化消息
    const init: {
      type: 'init'
      appPath: string
      onnxRuntimeBindingPath: string
      cacheDir?: string
      proxy?: { url: string; noProxyRules: string[] }
    } = {
      type: 'init',
      appPath: app.getAppPath(),
      onnxRuntimeBindingPath: onnxRuntimeBinaryService.bindingPath(),
    }
    const cacheDir = this.workerCacheDir()
    if (cacheDir !== undefined) init.cacheDir = cacheDir
    // info 本地下载代理：随 Worker 初始化下发（Worker 不继承主进程 dispatcher，需显式配置）
    const proxy = resolveDownloadProxy()
    if (proxy.enabled && proxy.url) {
      init.proxy = { url: proxy.url, noProxyRules: proxy.noProxyRules }
    }
    worker.postMessage(init)
    this.worker = worker
    return worker
  }

  // Worker 缓存目录，子类可覆盖
  protected workerCacheDir(): string | undefined {
    return undefined
  }

  // 处理 Worker 消息
  private handleMessage(msg: InferenceResponse): void {
    switch (msg.type) {
      case 'log': {
        aiLogger.info(`[InferenceService:${this.kind}:worker] ${msg.message}`)
        return
      }
      case 'progress': {
        const p = msg as InferenceProgressMessage
        this.pending.get(p.id)?.onProgress?.({
          status: p.status,
          file: p.file,
          loaded: p.loaded,
          total: p.total,
          progress: p.progress,
        })
        return
      }
      case 'result': {
        const pending = this.pending.get(msg.id)
        if (!pending) return
        this.pending.delete(msg.id)
        pending.cleanup()
        pending.resolve({
          embeddings: msg.embeddings ?? null,
          text: msg.text ?? null,
          lines: msg.lines ?? null,
          tokenCounts: msg.tokenCounts ?? null,
        })
        return
      }
      case 'error': {
        const pending = this.pending.get(msg.id)
        if (!pending) return
        this.pending.delete(msg.id)
        pending.cleanup()
        pending.reject(new Error(msg.message))
        return
      }
    }
  }

  // 全部失败
  private failAll(err: Error): void {
    if (this.pending.size === 0) return
    aiLogger.error(`[InferenceService:${this.kind}] inference worker failed`, err)
    for (const [, pending] of this.pending) {
      pending.cleanup()
      pending.reject(err)
    }
    this.pending.clear()
  }

  // 发送请求
  protected async send(
    request: DistributiveOmit<InferenceRequest, 'id'>,
    opts: { onProgress?: (p: InferenceProgress) => void; signal?: AbortSignal } = {},
  ): Promise<InferenceResult> {
    if (opts.signal?.aborted) {
      throw opts.signal.reason instanceof Error ? opts.signal.reason : new Error('aborted')
    }
    this.clearIdleReleaseTimer()
    try {
      const result = await this.queue.add(() => this.sendNow(request, opts))
      if (!result) throw new Error('inference request queue did not return a result')
      return result
    } finally {
      this.scheduleIdleReleaseIfNeeded()
    }
  }

  // 立即发送
  private sendNow(
    request: DistributiveOmit<InferenceRequest, 'id'>,
    opts: { onProgress?: (p: InferenceProgress) => void; signal?: AbortSignal },
  ): Promise<InferenceResult> {
    const worker = this.ensureWorker()
    const id = String(++this.idSeq)
    return new Promise((resolve, reject) => {
      if (opts.signal?.aborted) {
        reject(opts.signal.reason instanceof Error ? opts.signal.reason : new Error('aborted'))
        return
      }
      const onAbort = () => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        reject(opts.signal?.reason instanceof Error ? opts.signal.reason : new Error('aborted'))
      }
      const cleanup = () => opts.signal?.removeEventListener('abort', onAbort)
      this.pending.set(id, { resolve, reject, onProgress: opts.onProgress, cleanup })
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      worker.postMessage({ ...request, id } as InferenceRequest)
    })
  }

  // 终止 Worker
  async terminate(): Promise<void> {
    this.clearIdleReleaseTimer()
    if (!this.worker) return
    const worker = this.worker
    this.worker = null
    this.failAll(new Error('inference host terminated'))
    await worker.terminate()
  }

  // 终止 Worker 后执行回调，期间阻止新 Worker 启动
  async terminateThen<T>(after: () => Promise<T>): Promise<T> {
    this.closing = true
    try {
      await this.terminate()
      return await after()
    } finally {
      this.closing = false
    }
  }

  // 空闲释放调度
  private scheduleIdleReleaseIfNeeded(): void {
    if (!this.worker || this.queue.pending > 0 || this.queue.size > 0) return
    this.clearIdleReleaseTimer()
    this.idleReleaseTimer = setTimeout(() => {
      this.idleReleaseTimer = null
      void this.releaseWorkerIfIdle()
    }, INFERENCE_WORKER_IDLE_TIMEOUT_MS)
    this.idleReleaseTimer.unref()
  }

  private clearIdleReleaseTimer(): void {
    if (!this.idleReleaseTimer) return
    clearTimeout(this.idleReleaseTimer)
    this.idleReleaseTimer = null
  }

  private async releaseWorkerIfIdle(): Promise<void> {
    if (!this.worker || this.queue.pending > 0 || this.queue.size > 0) return
    aiLogger.info(`[InferenceService:${this.kind}] releasing idle inference worker`)
    try {
      await this.terminate()
    } catch (error) {
      aiLogger.warn(`[InferenceService:${this.kind}] failed to terminate idle worker`, error)
    }
  }
}