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

/** 执行 OCR（带缓存，用于聊天附件流程） */
export async function ocrProcessChat(requestData: { requestBody: { body: { filePath: string } } }) {
  const { filePath } = requestData.requestBody.body
  const { ocrImageToText } = await import('../../../aiRuntime/core/ocrImageToText')
  const text = await ocrImageToText(filePath)
  return { text }
}

// === 新增以下函数 ===

/** 文档转 Markdown */
export async function documentToMarkdown(requestData: { requestBody: { body: { filePath: string; processorId?: string; config?: Record<string, unknown> } } }) {
  const { filePath, processorId, config } = requestData.requestBody.body
  const result = await fileProcessingService.documentToMarkdown(filePath, processorId, config)
  return { markdown: result.markdown }
}

/** 检查处理器可用性 */
export async function checkAvailability(requestData: { requestBody: { body: { processorId: string } } }) {
  const { processorId } = requestData.requestBody.body
  const { fileProcessorRegistry } = await import('../../../aiRuntime/inference/FileProcessorRegistry')
  return { available: fileProcessorRegistry.isAvailable(processorId) }
}

/** 启动文件处理作业 */
export async function startJob(requestData: {
  requestBody: { body: { feature: string; processorId: string; filePath: string; options?: Record<string, unknown> } }
}) {
  const { feature, processorId, filePath, options } = requestData.requestBody.body
  const jobId = await fileProcessingService.startJob(
    feature as 'image_to_text' | 'document_to_markdown',
    processorId,
    filePath,
    options,
  )
  return { jobId }
}

/** 获取作业状态 */
export async function getJobStatus(requestData: {
  requestBody: { body: { jobId: string } }
}) {
  const { jobId } = requestData.requestBody.body
  const { jobManager } = await import('../../../aiRuntime/job/JobManager')
  const job = jobManager.getJob(jobId)
  return job ? { job } : { job: null }
}

/** 取消作业 */
export async function cancelJob(requestData: {
  requestBody: { body: { jobId: string } }
}) {
  const { jobId } = requestData.requestBody.body
  const { jobManager } = await import('../../../aiRuntime/job/JobManager')
  const success = jobManager.cancel(jobId)
  return { success }
}

/** 查询作业列表 */
export async function listJobs(requestData: {
  requestBody: { body: { status?: string[]; feature?: string; processorId?: string } }
}) {
  const { status, feature, processorId } = requestData.requestBody.body
  const { jobManager } = await import('../../../aiRuntime/job/JobManager')
  const jobs = jobManager.listJobs({
    status: status as Array<'pending' | 'running' | 'completed' | 'failed' | 'cancelled'> | undefined,
    feature: feature as 'image_to_text' | 'document_to_markdown' | undefined,
    processorId,
  })
  return { jobs }
}

/** 获取指定能力的所有可用处理器 */
export async function listCapabilities(requestData: { requestBody: { body: { feature: string } } }) {
  const { feature } = requestData.requestBody.body
  const { fileProcessorRegistry } = await import('../../../aiRuntime/inference/FileProcessorRegistry')
  const { PRESETS_FILE_PROCESSORS } = await import('../../../../../shared/fileProcessingPresets')

  const available = fileProcessorRegistry.getAvailable(feature as 'image_to_text' | 'document_to_markdown')

  const processors = available
    .map((h) => {
      const preset = PRESETS_FILE_PROCESSORS.find((p) => p.id === h.id)
      return preset ? { id: h.id, name: preset.displayName } : null
    })
    .filter(Boolean) as Array<{ id: string; name: string }>

  return { processors }
}