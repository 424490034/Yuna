import { AIFileProcessorStore } from '../../../nodeServer/store/ai/fileProcessor'
import { fileProcessingService } from '../../../aiRuntime/inference/FileProcessingService'
import type { FileProcessorOverride, FileProcessorCapabilityOverride } from '../../../../../shared/fileProcessingPresets'
import { createError } from '../../../ai/errors/errors'

// 设置默认处理器
export async function setDefault(requestData: { requestBody: { body: { feature: string; processorId: string } } }) {
  const { feature, processorId } = requestData.requestBody.body
  await AIFileProcessorStore.setDefaultProcessor(feature, processorId)
  return { success: true }
}

// 执行 OCR
export async function ocrProcess(requestData: { requestBody: { body: { filePath: string } } }) {
  const { filePath } = requestData.requestBody.body
  // 参数校验：filePath 必填，缺失时返回结构化错误（400），避免内部 TypeError 退化为 500
  if (!filePath || typeof filePath !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: filePath', { statusCode: 400 })
  }
  return fileProcessingService.processImage(filePath)
}

/** 执行 OCR（带缓存，用于聊天附件流程） */
export async function ocrProcessChat(requestData: { requestBody: { body: { filePath: string } } }) {
  const { filePath } = requestData.requestBody.body
  // 参数校验：filePath 必填
  if (!filePath || typeof filePath !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: filePath', { statusCode: 400 })
  }
  const { ocrImageToText } = await import('../../../aiRuntime/core/ocrImageToText')
  const text = await ocrImageToText(filePath)
  return { text }
}

/** 文档转 Markdown */
export async function documentToMarkdown(requestData: { requestBody: { body: { filePath: string; processorId?: string; config?: Record<string, unknown> } } }) {
  const { filePath, processorId, config } = requestData.requestBody.body
  // 参数校验：filePath 必填，缺失时返回结构化错误（400），避免缺参后内部校验退化为 500
  if (!filePath || typeof filePath !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: filePath', { statusCode: 400 })
  }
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

  // document_to_markdown 必须提供 output 路径
  if (feature === 'document_to_markdown' && (!options?.output || typeof options.output !== 'string')) {
    throw new Error('document_to_markdown 作业必须提供 output 路径（options.output）')
  }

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

/** 获取所有处理器覆盖配置 */
export async function getOverrides() {
  return AIFileProcessorStore.getAllOverrides()
}

/** 获取指定处理器的覆盖配置 */
export async function getProcessorOverride(requestData: { requestBody: { body: { processorId: string } } }) {
  const { processorId } = requestData.requestBody.body
  const override = AIFileProcessorStore.getProcessorOverride(processorId)
  return { override }
}

/** 更新指定处理器的覆盖配置 */
export async function updateProcessorOverride(requestData: { requestBody: { body: { processorId: string; override: FileProcessorOverride } } }) {
  const { processorId, override } = requestData.requestBody.body
  await AIFileProcessorStore.setProcessorOverride(processorId, override)
  return { success: true }
}

/** 更新指定处理器的 API Keys */
export async function updateApiKeys(requestData: { requestBody: { body: { processorId: string; apiKeys: string[] } } }) {
  const { processorId, apiKeys } = requestData.requestBody.body
  await AIFileProcessorStore.updateApiKeys(processorId, apiKeys)
  return { success: true }
}

/** 更新指定处理器的能力覆盖（apiHost/modelId） */
export async function updateCapabilityOverride(requestData: { requestBody: { body: { processorId: string; feature: string; override: FileProcessorCapabilityOverride } } }) {
  const { processorId, feature, override } = requestData.requestBody.body
  await AIFileProcessorStore.updateCapabilityOverride(processorId, feature, override)
  return { success: true }
}

/** 更新指定处理器的选项 */
export async function updateOptions(requestData: { requestBody: { body: { processorId: string; options: Record<string, unknown> } } }) {
  const { processorId, options } = requestData.requestBody.body
  await AIFileProcessorStore.updateOptions(processorId, options)
  return { success: true }
}

/** 获取合并后的处理器配置 */
export async function getMergedConfig(requestData: { requestBody: { body: { processorId: string; feature: string } } }) {
  const { processorId, feature } = requestData.requestBody.body
  const { PRESETS_FILE_PROCESSORS, mergeProcessorConfig } = await import('../../../../../shared/fileProcessingPresets')
  const preset = PRESETS_FILE_PROCESSORS.find((p) => p.id === processorId)
  if (!preset) return { config: null, error: 'Processor not found' }
  const capability = preset.capabilities.find((c) => c.feature === feature)
  if (!capability) return { config: null, error: `Feature ${feature} not supported by processor ${processorId}` }
  const override = AIFileProcessorStore.getProcessorOverride(processorId)
  const merged = mergeProcessorConfig(
    {
      id: preset.id,
      feature: capability.feature,
      displayName: preset.displayName,
      type: preset.type,
      description: preset.description,
      apiKey: capability.config?.apiKey ? [] : undefined,
      apiHost: capability.apiHost,
      modelId: capability.modelId,
      languages: capability.config?.languages,
    },
    override ?? undefined,
  )
  return { config: merged }
}

/** 获取可用处理器列表（含元数据） */
export async function getAvailableProcessors(requestData: { requestBody: { body: { feature?: string } } }) {
  const { feature } = requestData.requestBody.body
  const { fileProcessorRegistry } = await import('../../../aiRuntime/inference/FileProcessorRegistry')
  const { PRESETS_FILE_PROCESSORS, PROCESSOR_META_MAP } = await import('../../../../../shared/fileProcessingPresets')

  const allPresets = feature
    ? PRESETS_FILE_PROCESSORS.filter((p) => p.capabilities.some((c) => c.feature === feature))
    : PRESETS_FILE_PROCESSORS

  const result = allPresets.map((preset) => {
    const available = fileProcessorRegistry.isAvailable(preset.id)
    const meta = PROCESSOR_META_MAP[preset.id]
    return {
      id: preset.id,
      feature: preset.capabilities.map((c) => c.feature).join(','),
      displayName: preset.displayName,
      available,
      type: preset.type,
      icon: meta?.icon ?? '🔧',
      description: meta?.description ?? '',
      apiKeyWebsite: meta?.apiKeyWebsite,
    }
  })

  return { processors: result }
}