/**
 * 模型描述类型定义
 * 定义模型解析上下文、解析结果和模型基本信息
 */

/**
 * 模型解析上下文
 * 用于从注册表中查找和解析模型
 */
export interface ModelResolverContext {
  /** Provider 唯一标识 */
  providerId: string
  /** 模型标识符 */
  modelId: string
  /** 可选模式（如 'chat', 'responses'） */
  mode?: string
}

/**
 * 已解析的模型结果
 * 包含模型实例和关联的 Provider 信息
 */
export interface ResolvedModel {
  /** 解析后的语言模型实例 */
  // TODO: F12 替换为具体的 LanguageModelV3 类型
  model: unknown
  /** Provider 标识符 */
  providerId: string
  /** 模型标识符 */
  modelId: string
}

/**
 * 模型基本信息
 * 描述模型的基本属性和能力
 */
export interface ModelInfo {
  /** 模型唯一标识 */
  id: string
  /** 模型可读名称 */
  name: string
  /** 所属 Provider 标识符 */
  providerId: string
  /** 模型能力标签列表 */
  capabilities: string[]
}
