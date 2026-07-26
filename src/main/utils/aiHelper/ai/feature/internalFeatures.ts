// info 内部 Feature 聚合入口
// info 声明式插件聚合：每个 Feature 独立可测试，按 Provider 差异注入适配逻辑
// info 顺序很重要（reasoningExtraction 必须在 simulateStreaming 之前等）
// info 附件路由在消息准备阶段处理，此处不包含文档转换中间件

import type { RequestFeature } from './RequestFeature';

import { devtoolsFeature } from './devtoolsFeature';
import { gatewayUsageNormalizeFeature } from './gatewayUsageNormalizeFeature';
import { modelParamsFeature } from './modelParamsFeature';
import { pdfCompatibilityFeature } from './pdfCompatibilityFeature';
import { deepseekDsmlParserFeature } from './deepseekDsmlParserFeature';
import { reasoningExtractionFeature } from './reasoningExtractionFeature';
import { simulateStreamingFeature } from './simulateStreamingFeature';
import { anthropicCacheFeature } from './anthropicCacheFeature';
import { anthropicHeadersFeature } from './anthropicHeadersFeature';
import { openrouterReasoningFeature } from './openrouterReasoningFeature';
import { noThinkFeature } from './noThinkFeature';
import { qwenThinkingFeature } from './qwenThinkingFeature';
import { skipGeminiThoughtSignatureFeature } from './skipGeminiThoughtSignatureFeature';
import { providerWebSearchFeature } from './providerWebSearchFeature';
import { providerUrlContextFeature } from './providerUrlContextFeature';

// info 内置 Feature 列表（只读，按注册顺序）
// info 顺序约定：
// info devtools -> gatewayUsageNormalize -> modelParams -> pdfCompatibility ->
// info deepseekDsmlParser -> reasoningExtraction -> simulateStreaming ->
// info anthropicCache -> anthropicHeaders -> openrouterReasoning ->
// info noThink -> qwenThinking -> skipGeminiThoughtSignature ->
// info providerWebSearch -> providerUrlContext
export const INTERNAL_FEATURES: readonly RequestFeature[] = [
  devtoolsFeature,
  gatewayUsageNormalizeFeature,
  modelParamsFeature,
  pdfCompatibilityFeature,
  // info DeepSeek 专用：在推理提取之前重新提取 DSML 标记的工具调用
  deepseekDsmlParserFeature,
  reasoningExtractionFeature,
  simulateStreamingFeature,
  anthropicCacheFeature,
  anthropicHeadersFeature,
  openrouterReasoningFeature,
  noThinkFeature,
  qwenThinkingFeature,
  skipGeminiThoughtSignatureFeature,
  providerWebSearchFeature,
  providerUrlContextFeature,
];
