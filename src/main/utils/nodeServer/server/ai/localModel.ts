import { localEmbeddingDownloadService } from '../../../aiRuntime/inference/LocalEmbeddingDownloadService'
import { localOcrDownloadService } from '../../../aiRuntime/inference/LocalOcrDownloadService'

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
      // eslint-disable-next-line no-console
      console.error(`[localModel] background embedding download error:`, error)
    })
    return {
      status: localEmbeddingDownloadService.getStatus(),
      progress: localEmbeddingDownloadService.getProgress(),
    }
  }
  if (kind === 'ocr') {
    localOcrDownloadService.download().catch((error) => {
      // eslint-disable-next-line no-console
      console.error(`[localModel] background ocr download error:`, error)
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
    return {
      status: localEmbeddingDownloadService.getStatus(),
      progress: localEmbeddingDownloadService.getProgress(),
    }
  }
  if (kind === 'ocr') {
    localOcrDownloadService.cancel()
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
    return localEmbeddingDownloadService.remove()
  }
  if (kind === 'ocr') {
    return localOcrDownloadService.remove()
  }
  throw new Error(`Unknown model kind: ${kind}`)
}