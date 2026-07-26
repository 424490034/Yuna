// info 标准 Provider Extension 聚合入口
// info 将各独立扩展文件统一导出，便于 core.ts 引用与外部消费

import { BedrockExtension } from './bedrock';
import { CerebrasExtension } from './cerebras';
import { GroqExtension } from './groq';
import { HuggingFaceExtension } from './huggingface';
import { MistralExtension } from './mistral';
import { PerplexityExtension } from './perplexity';
import { TogetherAIExtension } from './togetherai';
import { GoogleVertexAnthropicExtension } from './vertexAnthropic';

// info 重新导出各扩展，便于外部按需引用
export { BedrockExtension } from './bedrock';
export type { AmazonBedrockProviderSettings } from './bedrock';

export { CerebrasExtension } from './cerebras';
export type { CerebrasProviderSettings } from './cerebras';

export { GroqExtension } from './groq';
export type { GroqProviderSettings } from './groq';

export { HuggingFaceExtension } from './huggingface';
export type { HuggingFaceProviderSettings } from './huggingface';

export { MistralExtension } from './mistral';
export type { MistralProviderSettings } from './mistral';

export { PerplexityExtension } from './perplexity';
export type { PerplexityProviderSettings } from './perplexity';

export { TogetherAIExtension } from './togetherai';
export type { TogetherAIProviderSettings } from './togetherai';

export { GoogleVertexAnthropicExtension } from './vertexAnthropic';
export type { GoogleVertexAnthropicProviderSettings } from './vertexAnthropic';

// info 标准扩展列表（8 个独立模块）
export const standardProviderExtensions = [
  BedrockExtension,
  CerebrasExtension,
  GroqExtension,
  HuggingFaceExtension,
  MistralExtension,
  PerplexityExtension,
  TogetherAIExtension,
  GoogleVertexAnthropicExtension,
] as const;
