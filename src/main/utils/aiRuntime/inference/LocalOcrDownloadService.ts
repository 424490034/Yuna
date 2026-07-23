import fs from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'

import { LOCAL_MODELS, type RemoteModelFile } from './localModelCatalog'
import { modelSourceOrder, resolveModelFileUrl } from './modelSource'
import { isLocalPaddleocrModelDownloaded, ocrModelDir, ocrModelPaths } from './ocrModelPaths'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { onnxRuntimeBinaryService } from './OnnxRuntimeBinaryService'
import { downloadFetch } from './downloadFetch'
import { aiLogger } from '../../logger'
import { parse } from 'yaml'
import { isInChina } from './regionUtils'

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
    const { ocrInferenceService } = await import('./OcrInferenceService')
    await ocrInferenceService.terminateThen(() => this.cleanup())
    return { removed: true }
  }

  // 下载单个权重文件，支持镜像回退
  private async downloadFile(
    file: RemoteModelFile,
    dest: string,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<void> {
    const inChina = isInChina()
    const urls = modelSourceOrder(inChina).map((id) => resolveModelFileUrl(id, file.repo, file.remoteFile))
    let lastError: unknown
    for (const url of urls) {
      try {
        await this.fetchToFile(url, dest, file.minBytes, signal, onProgress)
        return
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
        aiLogger.warn(`mirror failed for ${file.fileName}, trying next`, { url, error: String(error) })
      }
    }
    throw lastError instanceof Error ? lastError : new Error(`failed to download ${file.fileName}`)
  }

  // 下载 inference.yml 并解析字典
  private async downloadDictionary(dest: string, signal: AbortSignal): Promise<void> {
    const { repo, sourceFile, minBytes } = LOCAL_MODELS.ocr.dictionary
    const inChina = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Shanghai'
    const urls = modelSourceOrder(inChina).map((id) => resolveModelFileUrl(id, repo, sourceFile))
    let lastError: unknown
    for (const url of urls) {
      try {
        const response = await downloadFetch(url, { signal })
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
        const yml = await response.text()
        const bytes = Buffer.byteLength(yml, 'utf8')
        if (bytes < minBytes) throw new Error(`dictionary source from ${url} too small (${bytes} bytes)`)
        const dictText = dictTextFromInferenceYml(yml)
        const tmp = `${dest}.tmp`
        await fs.promises.writeFile(tmp, dictText)
        await fs.promises.rename(tmp, dest)
        return
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
        aiLogger.warn('dictionary mirror failed, trying next', { url, error: String(error) })
      }
    }
    throw lastError instanceof Error ? lastError : new Error('failed to download OCR dictionary')
  }

  // 流式下载文件到磁盘
  private async fetchToFile(
    url: string,
    dest: string,
    minBytes: number,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<void> {
    const response = await downloadFetch(url, { signal })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`)

    const total = Number(response.headers.get('content-length')) || 0
    const tmp = `${dest}.tmp`
    let received = 0
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length
        if (total > 0) onProgress(received / total)
        callback(null, chunk)
      },
    })

    try {
      const webStream = response.body as unknown as NodeWebReadableStream<Uint8Array>
      await pipeline(Readable.fromWeb(webStream), counter, fs.createWriteStream(tmp), { signal })
    } catch (error) {
      await fs.promises.rm(tmp, { force: true })
      throw error
    }

    if (received < minBytes) {
      await fs.promises.rm(tmp, { force: true })
      throw new Error(`download from ${url} too small (${received} bytes)`)
    }
    await fs.promises.rename(tmp, dest)
    onProgress(1)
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