// info Provider 模型列表类型定义

import type { DiscoveredModelMetadata } from './discoveredModelMetadataCore';
import type { DiscoveredReasoningLadder } from './reasoningLadderCore';

// info 支持的 API 协议类型
export type ApiProtocol =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-gemini';

// info 模型列表项（统一格式）
export interface ModelListItem {
  // info 模型唯一标识
  id: string;
  // info 模型显示名称（可选）
  name?: string;
  // info 发现到的元数据（可选；无可用字段时不产生该键）
  metadata?: DiscoveredModelMetadata;
  // info 发现的 reasoning 梯度（对象形态/扁平方言；无梯度时不产生该键）
  reasoningLadder?: DiscoveredReasoningLadder;
}

// info listModels 输入配置
export interface ListModelsConfig {
  // info API 协议
  apiProtocol: ApiProtocol;
  // info API Base URL（可选，缺省取协议默认值）
  baseUrl?: string;
  // info API Key（可选，部分协议需要）
  apiKey?: string;
  // info 自定义请求头（可选）
  headers?: Record<string, string>;
  // info 厂商 ID（可选，用于日志区分）
  vendorId?: string;
  // info fetch 注入（可选；调用方传提供商代理 fetch，缺省走全局 fetch）
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}
