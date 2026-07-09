// info Anthropic beta header 解析工具
// info 同步自 cherry-studio src/main/ai/utils/anthropicHeaders.ts
// info 按 (assistant, model, provider) 动态计算 anthropic-beta 标志列表
// info 被 anthropicHeadersFeature 消费，写入 params.headers['anthropic-beta']
// info
// info 适配差异：
// info   - cherry-studio 使用完整 Model/Provider schema 类型
// info   - yuan-platform 使用 Record<string, unknown> + modelPredicates 推断

import type { ModelLike, ProviderLike } from './modelPredicates';
import {
  isClaude4SeriesModel,
  isClaude45ReasoningModel,
  isAwsBedrockProvider,
  isVertexProvider,
} from './modelPredicates';

// info interleaved thinking beta 标志
// info Claude 4.5 reasoning + native function-calling tool use 必须发送此标志
const INTERLEAVED_THINKING_HEADER = 'interleaved-thinking-2025-05-14';

// info web search beta 标志
// info Claude 4 系列在 Vertex 上启用 web search 时需要
const WEBSEARCH_HEADER = 'web-search-2025-03-05';

// info 助手设置的最小契约
export interface AssistantLike {
  settings?: {
    enableWebSearch?: boolean;
  } & Record<string, unknown>;
}

// info 计算请求应包含的 anthropic-beta 标志名列表
// info 同步自 cherry-studio addAnthropicHeaders
// info 返回 string[]，空数组表示无需发送 anthropic-beta header
export function addAnthropicHeaders(
  assistant: AssistantLike | undefined,
  model: ModelLike | string,
  provider?: ProviderLike,
): string[] {
  const headers: string[] = [];

  // info Claude 4.5 reasoning + native function-calling tool use
  // info NOT on Vertex / Bedrock（这些 provider 以不同方式处理 interleaved thinking）
  if (
    isClaude45ReasoningModel(model) &&
    !(provider && (isVertexProvider(provider) || isAwsBedrockProvider(provider)))
  ) {
    headers.push(INTERLEAVED_THINKING_HEADER);
  }

  // info Claude 4 系列在 Vertex 上启用 web search
  if (isClaude4SeriesModel(model)) {
    if (provider && isVertexProvider(provider) && assistant?.settings?.enableWebSearch) {
      headers.push(WEBSEARCH_HEADER);
    }
  }

  return headers;
}
