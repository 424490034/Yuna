// info Provider 配置类型定义
// info 基于 RuntimeConfig 派生，用于构建 provider 实例的基础配置
// info 设计：
// info   - ProviderConfig 复用 AppRuntimeConfig 的 apiKey/baseURL/headers 等字段
// info   - 额外扩展 endpoint 字段（用于标识图像生成等特殊端点）
// info   - ProviderCapabilities 描述模型能力开关（供 provider 选项构建器消费）
// info   - CompletionsResult 描述补全操作的统一返回形态

import type { ProviderOptions } from '@ai-sdk/provider-utils';

// info Provider 配置（基于 RuntimeConfig 派生，去除 plugins/provider）
export type ProviderConfig = {
  // info API Key
  apiKey?: string;
  // info API Base URL
  baseURL?: string;
  // info 自定义请求头（与 defaultAppHeaders 合并，caller 优先）
  headers?: Record<string, string>;
  // info Provider options（vendor bag）
  providerOptions?: ProviderOptions;
  /**
   * 从 baseURL 提取的 API 端点路径
   * 用于标识图像生成端点等特殊场景
   * @example 'chat/completions', 'images/generations', 'predict'
   */
  endpoint?: string;
};

// info 模型能力标志（从模型属性和 assistant 设置计算）
// info provider 选项构建器据此决定是否发送对应参数
export interface ProviderCapabilities {
  // info 是否发送 reasoning/thinking 参数
  enableReasoning: boolean;
  // info 是否启用 provider 原生 web search
  enableWebSearch: boolean;
  // info 是否让模型内联生成图像
  enableGenerateImage: boolean;
  // info 是否启用 provider 原生 URL context
  enableUrlContext: boolean;
}

// info Token 用量（最小契约）
export interface CompletionUsage {
  // info 输入 token 数
  inputTokens?: number;
  // info 输出 token 数
  outputTokens?: number;
  // info 总 token 数
  totalTokens?: number;
}

// info 补全操作结果
export type CompletionsResult = {
  // info 获取生成的文本
  getText: () => string;
  // info 可选的 token 用量
  usage?: CompletionUsage;
};
