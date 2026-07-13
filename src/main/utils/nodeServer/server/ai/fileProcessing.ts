import { AIFileProcessorStore } from '../../../nodeServer/store/ai/fileProcessor'
import { fileProcessingService } from '../../../aiRuntime/inference/FileProcessingService'

// 获取处理器列表
export async function list() {
  return AIFileProcessorStore.getAllProcessors()
}

// 更新处理器配置
export async function config(requestData: { requestBody: { body: { processorId: string; config: Record<string, unknown> } } }) {
  const { processorId, config: configData } = requestData.requestBody.body
  await AIFileProcessorStore.updateProcessorConfig(processorId, configData)
  return { success: true }
}

// 设置默认处理器
export async function setDefault(requestData: { requestBody: { body: { feature: string; processorId: string } } }) {
  const { feature, processorId } = requestData.requestBody.body
  await AIFileProcessorStore.setDefaultProcessor(feature, processorId)
  return { success: true }
}

// 执行 OCR
export async function ocrProcess(requestData: { requestBody: { body: { filePath: string } } }) {
  const { filePath } = requestData.requestBody.body
  return fileProcessingService.processImage(filePath)
}