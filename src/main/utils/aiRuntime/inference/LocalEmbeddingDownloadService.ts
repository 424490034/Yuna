import fs from 'node:fs'
import path from 'node:path'

import { LOCAL_MODELS } from './localModelCatalog'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'
import { EMBEDDING_MODELS_DIR } from './localModelPaths'
import { aiLogger } from '../../logger'
import { clearResumeParts } from './resilientDownload'
import { modelSourceCandidates } from './modelSource'
import { prefetchEmbeddingModel } from './embeddingModelPrefetch'
import { createDownloadGroup, withDownloadGroup } from '../downloadCenter/downloadGroup'
import { clearExternalModel } from './localModelExternalImport'

// 日志上下文
const log = (msg: string, ...args: unknown[]) => aiLogger.info(`[LocalEmbeddingDownloadService] ${msg}`, ...args)
// 诊断日志（定位 isReady 为 false 的根因）
const diag = (msg: string, ...args: unknown[]) => aiLogger.info(`[LocalEmbeddingDownloadService:DIAG] ${msg}`, ...args)

// Embedding 模型配置
const { repo: MODEL_REPO, dtype: MODEL_DTYPE, readyFile: MODEL_FILE } = LOCAL_MODELS.embedding

// onnxruntime 二进制阶段在进度条中的占比（10%）
const ONNXRUNTIME_PERCENT = 10

// 递归检查 `fileName` 是否存在于 `dir` 下（transformers.js 缓存嵌套多层）
function containsFile(dir: string, fileName: string, depth = 0): boolean {
  if (depth > 8) return false
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    let isDirectory = entry.isDirectory()
    // info 整合包以目录链接接入 main/master，需要跟随链接判断目录
    if (!isDirectory && entry.isSymbolicLink()) {
      try {
        isDirectory = fs.statSync(full).isDirectory()
      } catch {
        isDirectory = false
      }
    }
    if (isDirectory) {
      if (containsFile(full, fileName, depth + 1)) return true
    } else if (entry.name === fileName) {
      return true
    }
  }
  return false
}

/**
 * 本地 Embedding 模型下载服务
 * 下载委托给推理 Worker（transformers.js），
 * 共享的下载/取消/广播机制继承自 LocalModelDownloadService
 */
class LocalEmbeddingDownloadService extends LocalModelDownloadService {
  protected readonly kind = 'embedding' as const

  // 模型缓存根目录
  private modelsRootDir(): string {
    return EMBEDDING_MODELS_DIR
  }

  // 模型仓库目录
  private modelDir(): string {
    return path.join(this.modelsRootDir(), ...MODEL_REPO.split('/'))
  }

  // info 权重是否已在磁盘（不含 onnxruntime 依赖）
  override hasWeights(): boolean {
    return containsFile(this.modelDir(), MODEL_FILE)
  }

  // info 运行时依赖：共享 onnxruntime 二进制
  override runtimeReady(): boolean {
    return onnxRuntimeBinaryService.isReady()
  }

  protected isReady(): boolean {
    const onnxReady = this.runtimeReady()
    const modelDirPath = this.modelDir()
    const hasModelFile = this.hasWeights()

    // 诊断日志
    if (!onnxReady || !hasModelFile) {
      diag('isReady check failed', {
        onnxReady,
        hasModelFile,
        modelDir: modelDirPath,
        modelsRootDir: this.modelsRootDir(),
      })
      // 列出 modelDir 下的目录结构（如果存在）
      if (fs.existsSync(modelDirPath)) {
        try {
          const entries = fs.readdirSync(modelDirPath, { withFileTypes: true })
          diag('modelDir contents:', entries.map((e) => ({ name: e.name, isDir: e.isDirectory() })))
          // 递归列出所有子目录的内容
          for (const entry of entries) {
            if (entry.isDirectory()) {
              const subPath = path.join(modelDirPath, entry.name)
              const subEntries = fs.readdirSync(subPath, { withFileTypes: true })
              diag(`  ${entry.name}/ contents:`, subEntries.map((e) => e.name))
            }
          }
        } catch (e) {
          diag('modelDir read error:', String(e))
        }
      } else {
        diag('modelDir does NOT exist at all')
        // 列出 modelsRootDir（如果存在），看看有哪些目录
        const rootDir = this.modelsRootDir()
        if (fs.existsSync(rootDir)) {
          try {
            const rootEntries = fs.readdirSync(rootDir, { withFileTypes: true })
            diag('modelsRootDir contents:', rootEntries.map((e) => ({ name: e.name, isDir: e.isDirectory() })))
          } catch (e) {
            diag('modelsRootDir read error:', String(e))
          }
        } else {
          diag('modelsRootDir does NOT exist either')
        }
      }
    }

    return onnxReady && hasModelFile
  }

  protected async performDownload(signal: AbortSignal): Promise<void> {
    // 本次 Embedding 模型下载批次
    const group = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.embedding',
      title: '本地 Embedding 模型下载',
    })
    await withDownloadGroup(group, async () => {
      // 第一阶段：确保 onnxruntime 二进制就绪
      await onnxRuntimeBinaryService.ensure(signal, (fraction) => {
        this.onProgress({ status: 'downloading', percent: Math.round(fraction * ONNXRUNTIME_PERCENT) })
      })

      // 第二阶段：加载 embedding 模型权重（通过 Worker），失败按镜像候选回退
      const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
      const candidates = modelSourceCandidates()
      let lastError: unknown
      for (const source of candidates) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await prefetchEmbeddingModel(source, signal, (percent) => {
            this.onProgress({ status: 'downloading', percent: Math.round(ONNXRUNTIME_PERCENT + ((100 - ONNXRUNTIME_PERCENT) * percent) / 100) })
          })
          // eslint-disable-next-line no-await-in-loop
          await embeddingInferenceService.loadEmbedding(
            source,
            MODEL_REPO,
            MODEL_DTYPE,
            (p) => this.broadcastProgress(p),
            signal,
          )
          lastError = undefined
          break
        } catch (error) {
          if (signal.aborted) throw error
          lastError = error
          aiLogger.warn('embedding model source failed, trying next', {
            remoteHost: source.remoteHost,
            error: String(error),
          })
        }
      }
      if (lastError) throw lastError

      // 注册到模型表
      const { registerLocalEmbeddingModel } = await import('./localEmbeddingRegistration')
      await registerLocalEmbeddingModel()
    })
  }

  // info 下载失败保留已缓存的权重与续传边车，避免每次重试从头开始；
  // info 彻底清理走显式重置/删除
  protected override async cleanupAfterError(): Promise<void> {
    const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
    await embeddingInferenceService.terminate()
  }

  override cancel(): void {
    super.cancel()
    // 终止 Worker 立即停止下载，不等待
    import('./EmbeddingInferenceService').then(({ embeddingInferenceService }) => {
      void embeddingInferenceService.terminate()
    })
  }

  async remove(): Promise<{ removed: boolean }> {
    const { unregisterLocalEmbeddingModelIfUnused } = await import('./localEmbeddingRegistration')
    const { removed } = await unregisterLocalEmbeddingModelIfUnused()
    if (!removed) {
      return { removed: false }
    }
    // info 外部登记模型只注销链接，保留用户目录
    if (await clearExternalModel('embedding', MODEL_REPO)) {
      return { removed: true }
    }
    try {
      const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
      await embeddingInferenceService.terminateThen(async () => {
        await clearResumeParts(path.join(this.modelsRootDir(), '.resume'))
        await fs.promises.rm(this.modelsRootDir(), { recursive: true, force: true })
      })
    } catch (error) {
      log('failed to unload worker or delete embedding weights on removal', error)
      const { registerLocalEmbeddingModel } = await import('./localEmbeddingRegistration')
      await registerLocalEmbeddingModel()
      throw error
    }
    return { removed: true }
  }

  // 转换推理进度为下载进度
  private broadcastProgress(p: { status?: string; progress?: number; loaded?: number; total?: number; file?: string }): void {
    if (typeof p.file !== 'string' || !p.file.endsWith('.onnx')) return

    let rawPercent: number
    if (typeof p.progress === 'number') {
      rawPercent = p.progress
    } else if (p.total) {
      rawPercent = ((p.loaded ?? 0) / p.total) * 100
    } else if (p.status === 'done') {
      rawPercent = 100
    } else {
      return
    }

    const percent = Math.round(ONNXRUNTIME_PERCENT + (rawPercent * (100 - ONNXRUNTIME_PERCENT)) / 100)
    this.onProgress({ status: p.status ?? 'downloading', percent, loaded: p.loaded, total: p.total, file: p.file })
  }
}

export const localEmbeddingDownloadService = new LocalEmbeddingDownloadService()