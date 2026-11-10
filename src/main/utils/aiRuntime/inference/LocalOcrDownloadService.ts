import fs from 'node:fs'

import { LOCAL_MODELS, type RemoteModelFile } from './localModelCatalog'
import { modelFileUrls } from './modelSource'
import { isLocalPaddleocrModelDownloaded, ocrModelDir, ocrModelPaths } from './ocrModelPaths'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'
import { downloadToFile } from './resilientDownload'
import { clearExternalModel } from './localModelExternalImport'
import { aiLogger } from '../../logger'
import { parse } from 'yaml'

// 解析 inference.yml 提取字符字典
function dictTextFromInferenceYml(yml: string): string {
  const config = parse(yml) as { PostProcess?: { character_dict?: unknown } } | null
  const characters = config?.PostProcess?.character_dict
  if (!Array.isArray(characters) || characters.length === 0) {
    throw new Error('inference.yml is missing PostProcess.character_dict')
  }
  return `\n${characters.map(String).join('\n')}\n`
}

/**
 * 本地 PaddleOCR 模型下载服务
 * 下载检测权重、识别权重、字典文件，支持镜像回退和聚合进度
 */
class LocalOcrDownloadService extends LocalModelDownloadService {
  protected readonly kind = 'ocr' as const

  protected isReady(): boolean {
    return onnxRuntimeBinaryService.isReady() && isLocalPaddleocrModelDownloaded()
  }

  protected async performDownload(signal: AbortSignal): Promise<void> {
    const paths = ocrModelPaths()
    const weights = LOCAL_MODELS.ocr.weights
    const DICTIONARY_WEIGHT = 1
    const ONNXRUNTIME_WEIGHT = 20
    const totalWeight =
      Object.values(weights).reduce((sum, file) => sum + file.weight, 0) + DICTIONARY_WEIGHT + ONNXRUNTIME_WEIGHT
    let doneWeight = 0

    // 第一阶段：onnxruntime 二进制
    await onnxRuntimeBinaryService.ensure(signal, (fraction) => {
      const percent = Math.round((100 * ONNXRUNTIME_WEIGHT * fraction) / totalWeight)
      this.onProgress({ status: 'downloading', percent })
    })
    doneWeight += ONNXRUNTIME_WEIGHT

    // 创建模型目录
    await fs.promises.mkdir(ocrModelDir(), { recursive: true })

    // 第二阶段：下载权重文件
    for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
      const file = weights[key]
      // eslint-disable-next-line no-await-in-loop
      await this.downloadFile(file, paths[key], signal, (fraction) => {
        const percent = Math.round((100 * (doneWeight + file.weight * fraction)) / totalWeight)
        this.onProgress({ status: 'downloading', percent })
      })
      doneWeight += file.weight
    }

    // 第三阶段：下载并解析字典文件
    await this.downloadDictionary(paths.charactersDictionary, signal)
    // 下载完成后提升为默认处理器
    await this.promoteToDefault()
  }

  protected override async cleanupAfterError(): Promise<void> {
    await this.cleanup()
    // 检查 embedding 模型是否仍在就绪状态
    // 如果 embedding 未就绪，则 onnxruntime 二进制无人使用，可以安全删除
    const { localEmbeddingDownloadService } = await import('./LocalEmbeddingDownloadService')
    await onnxRuntimeBinaryService.removeIfUnused(localEmbeddingDownloadService.getStatus() === 'ready')
  }

  async remove(): Promise<{ removed: boolean }> {
    await this.demoteFromDefault()
    // info 外部登记模型只注销路径，保留用户目录
    if (await clearExternalModel('ocr', 'ocr')) {
      return { removed: true }
    }
    const { ocrInferenceService } = await import('./OcrInferenceService')
    await ocrInferenceService.terminateThen(() => this.cleanup())
    return { removed: true }
  }

  // 下载单个权重文件（镜像回退 + 自动重试 + 断点续传）
  private async downloadFile(
    file: RemoteModelFile,
    dest: string,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<void> {
    const urls = modelFileUrls(file.repo, file.remoteFile)
    await downloadToFile({
      urls,
      dest,
      signal,
      minBytes: file.minBytes,
      onProgress: (progress) => onProgress(progress.total ? progress.loaded / progress.total : 0),
      onAttempt: ({ url, attempt, error }) => {
        if (error) {
          aiLogger.warn(`ocr weight attempt failed, retrying`, { file: file.fileName, url, attempt, error: String(error) })
        }
      },
    })
  }

  // 下载 inference.yml 并解析字典（镜像回退 + 自动重试）
  private async downloadDictionary(dest: string, signal: AbortSignal): Promise<void> {
    const { repo, sourceFile, minBytes } = LOCAL_MODELS.ocr.dictionary
    const tmp = `${dest}.download`
    const urls = modelFileUrls(repo, sourceFile)
    try {
      await downloadToFile({
        urls,
        dest: tmp,
        signal,
        minBytes,
        onAttempt: ({ url, attempt, error }) => {
          if (error) {
            aiLogger.warn('ocr dictionary attempt failed, retrying', { url, attempt, error: String(error) })
          }
        },
      })
      const yml = await fs.promises.readFile(tmp, 'utf8')
      const dictText = dictTextFromInferenceYml(yml)
      await fs.promises.writeFile(`${dest}.tmp`, dictText)
      await fs.promises.rename(`${dest}.tmp`, dest)
    } finally {
      await fs.promises.rm(tmp, { force: true })
    }
  }

  // 提升为默认图片处理器
  private async promoteToDefault(): Promise<void> {
    const { AIFileProcessorStore } = await import('../../nodeServer/store/ai/fileProcessor')
    AIFileProcessorStore.setDefaultProcessor('image_to_text', 'local-paddleocr')
    aiLogger.info('[LocalOcrDownloadService] promoted local-paddleocr to default image processor')
  }

  // 取消默认处理器
  private async demoteFromDefault(): Promise<void> {
    const { AIFileProcessorStore } = await import('../../nodeServer/store/ai/fileProcessor')
    const current = AIFileProcessorStore.getDefaultProcessor('image_to_text')
    if (current === 'local-paddleocr') {
      AIFileProcessorStore.setDefaultProcessor('image_to_text', 'system')
    }
  }

  // 清理模型文件
  private async cleanup(): Promise<void> {
    await fs.promises.rm(ocrModelDir(), { recursive: true, force: true })
  }
}

export const localOcrDownloadService = new LocalOcrDownloadService()