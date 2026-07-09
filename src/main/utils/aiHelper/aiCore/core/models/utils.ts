/**
 * 模型工具函数
 * 提供模型版本检测、ID 归一化和 Provider/Model 引用解析
 */

/**
 * AI SDK 模型联合类型
 * TODO: F12 替换为具体的 @ai-sdk/provider 类型
 */
export type AiSdkModel = {
  readonly specificationVersion: string
  readonly modelId: string
  readonly provider: string
}

/**
 * 检查模型是否为 AI SDK v2 语言模型
 *
 * @param model - 要检查的模型对象
 * @returns 如果模型是 v2 规格则返回 true
 */
export function isV2Model(model: AiSdkModel): boolean {
  return typeof model === 'object' && model !== null && model.specificationVersion === 'v2'
}

/**
 * 检查模型是否为 AI SDK v3 语言模型
 *
 * @param model - 要检查的模型对象
 * @returns 如果模型是 v3 规格则返回 true
 */
export function isV3Model(model: AiSdkModel): boolean {
  return typeof model === 'object' && model !== null && model.specificationVersion === 'v3'
}

/**
 * 检查对象是否拥有 modelId 属性
 *
 * @param model - 要检查的未知值
 * @returns 如果对象包含字符串类型的 modelId 属性则返回 true
 */
export function hasModelId(model: unknown): model is { modelId: string } {
  if (typeof model !== 'object' || model === null) {
    return false
  }

  if (!('modelId' in model)) {
    return false
  }

  const obj = model as Record<string, unknown>
  return typeof obj.modelId === 'string'
}

/**
 * 归一化模型 ID
 * 去除 provider 前缀，提取纯模型标识符
 *
 * @example
 * normalizeModelId('openai/gpt-4')  // => 'gpt-4'
 * normalizeModelId('gpt-4')         // => 'gpt-4'
 *
 * @param modelId - 可能包含 provider 前缀的模型标识符
 * @returns 纯模型标识符
 */
export function normalizeModelId(modelId: string): string {
  const slashIndex = modelId.indexOf('/')
  if (slashIndex !== -1 && slashIndex < modelId.length - 1) {
    return modelId.slice(slashIndex + 1)
  }
  return modelId
}

/**
 * 解析模型引用字符串
 * 将 'providerId/modelId' 格式的字符串解析为独立的 Provider ID 和 Model ID
 *
 * @example
 * parseModelRef('openai/gpt-4')  // => { providerId: 'openai', modelId: 'gpt-4' }
 * parseModelRef('gpt-4')         // => { providerId: undefined, modelId: 'gpt-4' }
 *
 * @param ref - 模型引用字符串
 * @returns 解析后的 Provider ID 和 Model ID
 */
export function parseModelRef(ref: string): { providerId: string; modelId: string } {
  const slashIndex = ref.indexOf('/')
  if (slashIndex !== -1 && slashIndex < ref.length - 1) {
    return {
      providerId: ref.slice(0, slashIndex),
      modelId: ref.slice(slashIndex + 1)
    }
  }
  return {
    providerId: '',
    modelId: ref
  }
}
