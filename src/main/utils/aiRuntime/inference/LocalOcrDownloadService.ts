import fs from 'node:fs'

import { LOCAL_MODELS, type RemoteModelFile } from './localModelCatalog'
import { modelFileUrls } from './modelSource'
import { isLocalPaddleocrModelDownloaded, ocrModelDir, ocrModelPaths } from './ocrModelPaths'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'
import { downloadToFile } from './resilientDownload'
import { createDownloadGroup, withDownloadGroup } from '../downloadCenter/downloadGroup'
import { clearExternalModel } from './localModelExternalImport'
import { aiLogger } from '../../logger'
import { writeFileAtomically } from '../core/atomicFile'
import { parse } from 'yaml'

// info 目标文件是否已完整存在（存在且不小于最小字节数）
async function isFileReady(filePath: string, minBytes: number): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(filePath)
    return stat.isFile() && stat.size >= minBytes
  } catch {
    return false
  }
}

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

  // info 权重与字典是否已在磁盘（不含 onnxruntime 依赖）
  override hasWeights(): boolean {
    return isLocalPaddleocrModelDownloaded()
  }

  // info 运行时依赖：共享 onnxruntime 二进制
  override runtimeReady(): boolean {
    return onnxRuntimeBinaryService.isReady()
  }

  protected isReady(): boolean {
    return this.runtimeReady() && this.hasWeights()
  }

  protected async performDownload(signal: AbortSignal): Promise<void> {
    // 本次 OCR 模型下载批次
    const group = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.ocr',
      title: '本地 OCR 模型下载',
    })
    await withDownloadGroup(group, async () => {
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

      // 第二阶段：下载权重文件（已完整存在的文件跳过，升级后仅补缺失部分）
      for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
        const file = weights[key]
        // eslint-disable-next-line no-await-in-loop
        if (await isFileReady(paths[key], file.minBytes)) {
          doneWeight += file.weight
          continue
        }
        // eslint-disable-next-line no-await-in-loop
        await this.downloadFile(file, paths[key], signal, (fraction) => {
          const percent = Math.round((100 * (doneWeight + file.weight * fraction)) / totalWeight)
          this.onProgress({ status: 'downloading', percent })
        })
        doneWeight += file.weight
      }

      // 第三阶段：下载并解析字典文件（已存在时跳过）
      if (
        !(await isFileReady(paths.charactersDictionary, LOCAL_MODELS.ocr.dictionary.minBytes))
      ) {
        await this.downloadDictionary(paths.charactersDictionary, signal)
      }
      // 下载完成后提升为默认处理器
      await this.promoteToDefault()
    })
  }

  // info 下载失败保留已完成的权重与 .part 续传边车，避免每次重试从头开始；
  // info 彻底清理走显式重置/删除，同时保留共享 onnxruntime 供下次重试直接复用
  protected override async cleanupAfterError(): Promise<void> {
    // info 故意不清理，等待用户重试或显式重置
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
      source: 'ide.local-model.ocr',
      requireDownloadCenter: true,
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
        source: 'ide.local-model.ocr',
        requireDownloadCenter: true,
        onAttempt: ({ url, attempt, error }) => {
          if (error) {
            aiLogger.warn('ocr dictionary attempt failed, retrying', { url, attempt, error: String(error) })
          }
        },
      })
      const yml = await fs.promises.readFile(tmp, 'utf8')
      const dictText = dictTextFromInferenceYml(yml)
      await writeFileAtomically(dest, dictText, { mode: 0o600 })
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