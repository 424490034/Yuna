// info 请求作用域类型定义
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/scope.ts
// info 每个请求构建一次，贯穿 Feature 门控和贡献收集

import type { EndpointType } from '../provider/endpoint';
import type { AppProviderId } from '../provider/aiSdkProviderId';

// info 模型能力定义
export interface ModelCapabilities {
  // info 是否启用推理
  enableReasoning: boolean;
  // info 是否启用网络搜索
  enableWebSearch: boolean;
  // info 是否启用 URL 上下文
  enableUrlContext: boolean;
  // info 是否启用图像生成
  enableGenerateImage: boolean;
  // info 是否支持工具调用
  isSupportedToolUse: boolean;
  // info 是否支持流式输出
  streamOutput: boolean;
  // info 网络搜索插件配置
  webSearchPluginConfig?: Record<string, unknown>;
}

// info SDK 配置
export interface SdkConfig {
  // info AI SDK provider ID
  readonly providerId: string;
  // info Provider 设置
  readonly providerSettings: Record<string, unknown>;
  // info 模型 ID
  readonly modelId: string;
}

// info 请求作用域
// info 构建一次，线程只读 — 所有 Feature 门控和贡献收集共享
export interface RequestScope {
  // info 原始请求对象
  readonly request: Record<string, unknown>;
  // info 取消信号
  readonly signal: AbortSignal | undefined;
  // info 模型对象
  readonly model: Record<string, unknown>;
  // info Provider 对象
  readonly provider: Record<string, unknown>;
  // info 助手对象
  readonly assistant: Record<string, unknown> | undefined;
  // info 模型能力（由 resolveCapabilities 填充）
  readonly capabilities: ModelCapabilities | undefined;
  // info SDK 配置
  readonly sdkConfig: SdkConfig;
  // info 端点类型
  readonly endpointType: EndpointType | undefined;
  // info AI SDK Provider ID（如 'openai', 'anthropic', 'openai-compatible'）
  readonly aiSdkProviderId: AppProviderId;
  // info MCP 工具 ID 集合
  readonly mcpToolIds: Set<string>;
}
