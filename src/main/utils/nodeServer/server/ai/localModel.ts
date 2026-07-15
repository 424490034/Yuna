import { localEmbeddingDownloadService } from '../../../aiRuntime/inference/LocalEmbeddingDownloadService'
import { localOcrDownloadService } from '../../../aiRuntime/inference/LocalOcrDownloadService'

// 获取本地模型状态
export async function status(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    return { status: localEmbeddingDownloadService.getStatus() }
  }
  if (kind === 'ocr') {
    return { status: localOcrDownloadService.getStatus() }
  }
  throw new Error(`Unknown model kind: ${kind}`)
}

// 下载本地模型
export async function download(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    await localEmbeddingDownloadService.download()
    return { status: localEmbeddingDownloadService.getStatus() }
  }
  if (kind === 'ocr') {
    await localOcrDownloadService.download()
    return { status: localOcrDownloadService.getStatus() }
  }
  throw new Error(`Unknown model kind: ${kind}`)
}

// 取消下载
export async function cancel(requestData: { requestBody: { body: { kind: string } } }) {
  const { kind } = requestData.requestBody.body
  if (kind === 'embedding') {
    localEmbeddingDownloadService.cancel()
    return { status: localEmbeddingDownloadService.getStatus() }
  }
  if (kind === 'ocr') {
    localOcrDownloadService.cancel()
    return { status: localOcrDownloadService.getStatus() }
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