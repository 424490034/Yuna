import { localEmbeddingDownloadService } from '../../../aiRuntime/inference/LocalEmbeddingDownloadService'
import { localOcrDownloadService } from '../../../aiRuntime/inference/LocalOcrDownloadService'
import { onnxRuntimeBinaryService } from '../../../aiRuntime/inference/OnnxRuntimeBinaryService'
import { aiLogger } from '../../../logger'

// 获取本地模型状态（含进度）
export async function status(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    return {
      status: localEmbeddingDownloadService.getStatus(),
      progress: localEmbeddingDownloadService.getProgress(),
    }
  }
  if (kind === 'ocr') {
    return {
      status: localOcrDownloadService.getStatus(),
      progress: localOcrDownloadService.getProgress(),
    }
  }
  throw new Error(`Unknown model kind: ${kind}`)
}

// 下载本地模型（非阻塞，后台下载）
export async function download(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    // 立即返回当前状态，后台继续下载，进度通过 IPC 广播
    localEmbeddingDownloadService.download().catch((error) => {
      // 用户主动取消使用 info 级别记录，避免误报
      if (error?.message?.includes('cancelled')) {
        aiLogger.info(`[localModel] embedding download cancelled by user`)
      } else {
        aiLogger.error(`[localModel] background embedding download error:`, error)
      }
      // 下载失败时清理共享 onnxruntime（取消时也清理）
      onnxRuntimeBinaryService.removeIfUnused(false).catch(() => {})
    })
    return {
      status: localEmbeddingDownloadService.getStatus(),
      progress: localEmbeddingDownloadService.getProgress(),
    }
  }
  if (kind === 'ocr') {
    localOcrDownloadService.download().catch((error) => {
      // 用户主动取消使用 info 级别记录，避免误报
      if (error?.message?.includes('cancelled')) {
        aiLogger.info(`[localModel] ocr download cancelled by user`)
      } else {
        aiLogger.error(`[localModel] background ocr download error:`, error)
      }
      // 下载失败时清理共享 onnxruntime（取消时也清理）
      onnxRuntimeBinaryService.removeIfUnused(false).catch(() => {})
    })
    return {
      status: localOcrDownloadService.getStatus(),
      progress: localOcrDownloadService.getProgress(),
    }
  }
  throw new Error(`Unknown model kind: ${kind}`)
}

// 取消下载
export async function cancel(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    localEmbeddingDownloadService.cancel()
    // 取消下载时清理共享 onnxruntime
    onnxRuntimeBinaryService.removeIfUnused(false).catch(() => {})
    return {
      status: localEmbeddingDownloadService.getStatus(),
      progress: localEmbeddingDownloadService.getProgress(),
    }
  }
  if (kind === 'ocr') {
    localOcrDownloadService.cancel()
    // 取消下载时清理共享 onnxruntime
    onnxRuntimeBinaryService.removeIfUnused(false).catch(() => {})
    return {
      status: localOcrDownloadService.getStatus(),
      progress: localOcrDownloadService.getProgress(),
    }
  }
  throw new Error(`Unknown model kind: ${kind}`)
}

// 删除本地模型
export async function remove(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    const result = await localEmbeddingDownloadService.remove()
    // 删除模型后清理共享 onnxruntime
    const ocrStatus = localOcrDownloadService.getStatus()
    await onnxRuntimeBinaryService.removeIfUnused(
      ocrStatus === 'ready' || ocrStatus === 'downloading',
    ).catch(() => {})
    return result
  }
  if (kind === 'ocr') {
    const result = await localOcrDownloadService.remove()
    // 删除模型后清理共享 onnxruntime
    const embeddingStatus = localEmbeddingDownloadService.getStatus()
    await onnxRuntimeBinaryService.removeIfUnused(
      embeddingStatus === 'ready' || embeddingStatus === 'downloading',
    ).catch(() => {})
    return result
  }
  throw new Error(`Unknown model kind: ${kind}`)
}