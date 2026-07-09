/**
 * 选项类型定义
 * 定义 Provider 运行选项和 Agent 配置类型
 */

/**
 * Provider 运行选项
 * 运行时配置 Provider 所需的参数
 */
export interface ProviderOptions {
  /** API 密钥 */
  apiKey?: string
  /** 基础 URL */
  baseURL?: string
  /** 自定义 HTTP 请求头 */
  headers?: Record<string, string>
  /** 模型 ID */
  modelId?: string
}
