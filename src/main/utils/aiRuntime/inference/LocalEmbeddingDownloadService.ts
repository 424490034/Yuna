import fs from 'node:fs'
import path from 'node:path'

import { app } from 'electron'
import { LOCAL_MODELS } from './localModelCatalog'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'

// 日志上下文
// eslint-disable-next-line no-console
const log = (msg: string, ...args: unknown[]) => console.log(`[LocalEmbeddingDownloadService] ${msg}`, ...args)
// 诊断日志（定位 isReady 为 false 的根因）
// eslint-disable-next-line no-console
const diag = (msg: string, ...args: unknown[]) => console.log(`[LocalEmbeddingDownloadService:DIAG] ${msg}`, ...args)

// Embedding 模型配置
const { repo: MODEL_REPO, dtype: MODEL_DTYPE, readyFile: MODEL_FILE } = LOCAL_MODELS.embedding

// onnxruntime 二进制阶段在进度条中的占比（10%）
const ONNXRUNTIME_PERCENT = 10

// 递归检查 `fileName` 是否存在于 `dir` 下（transformers.js 缓存嵌套多层）
function containsFile(dir: string, fileName: string): boolean {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (containsFile(path.join(dir, entry.name), fileName)) return true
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
    return path.join(app.getPath('userData'), 'local-models', 'embedding', 'models')
  }

  // 模型仓库目录
  private modelDir(): string {
    return path.join(this.modelsRootDir(), ...MODEL_REPO.split('/'))
  }

  protected isReady(): boolean {
    const onnxReady = onnxRuntimeBinaryService.isReady()
    const modelDirPath = this.modelDir()
    const hasModelFile = containsFile(modelDirPath, MODEL_FILE)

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
    // 第一阶段：确保 onnxruntime 二进制就绪
    await onnxRuntimeBinaryService.ensure(signal, (fraction) => {
      this.onProgress({ status: 'downloading', percent: Math.round(fraction * ONNXRUNTIME_PERCENT) })
    })

    // 第二阶段：加载 embedding 模型权重（通过 Worker）
    // 注意：EmbeddingInferenceService 和注册逻辑在后续任务中实现
    const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
    const { currentModelSource } = await import('./localEmbeddingProvider')
    const source = currentModelSource()
    await embeddingInferenceService.loadEmbedding(
      source,
      MODEL_REPO,
      MODEL_DTYPE,
      (p) => this.broadcastProgress(p),
      signal,
    )

    // 注册到模型表
    const { registerLocalEmbeddingModel } = await import('./localEmbeddingRegistration')
    await registerLocalEmbeddingModel()
  }

  protected override async cleanupAfterError(): Promise<void> {
    const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
    await embeddingInferenceService.terminateThen(() =>
      fs.promises.rm(this.modelsRootDir(), { recursive: true, force: true }),
    )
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
    try {
      const { embeddingInferenceService } = await import('./EmbeddingInferenceService')
      await embeddingInferenceService.terminateThen(() =>
        fs.promises.rm(this.modelsRootDir(), { recursive: true, force: true }),
      )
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