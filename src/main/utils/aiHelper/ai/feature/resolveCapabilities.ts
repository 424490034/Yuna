// info 模型能力解析器
// info 同步自 cherry-studio src/main/ai/runtime/aiSdk/params/capabilities.ts
// info 根据 (model, provider, assistant) 派生单请求能力标志
// info 第四轮同步：使用 modelPredicates 精细化模型识别，替换简单 settings 读取
// info 解决：模型能力开关不准（如 Sonar 自带 web search、o1 固定 reasoning 无法识别）
// info
// info 适配差异：
// info   - cherry-studio 依赖 @application PreferenceService + extensionRegistry 构建 webSearchPluginConfig
// info   - yuan-platform 有独立 web search 工具实现（tools/openclaw/web/），不需要 provider 原生 web search
// info   - 因此 webSearchPluginConfig 字段保留但未构建（undefined）

import type { ModelCapabilities } from './scope';
import type { ModelLike, ProviderLike } from '../../../aiRuntime/core/modelPredicates';
import {
  isFixedReasoningModel,
  isFunctionCallingModel,
  isGenerateImageModel,
  isPureGenerateImageModel,
  isSupportedReasoningEffortModel,
  isSupportedThinkingTokenModel,
  isSupportUrlContextProvider,
  isWebSearchModel,
  isOpenRouterBuiltInWebSearchModel,
  isAnthropicModel,
  isGeminiModel,
} from '../../../aiRuntime/core/modelPredicates';

// info 模型能力解析上下文
export interface CapabilityContext {
  model: Record<string, unknown>;
  provider: Record<string, unknown>;
  assistant: Record<string, unknown> | undefined;
}

// info 解析模型能力
// info 第四轮同步：使用 modelPredicates 精细化推断
export function resolveCapabilities(ctx: CapabilityContext): ModelCapabilities {
  const { model, provider, assistant } = ctx;

  const settings = (assistant?.settings as Record<string, unknown>) ?? {};
  const modelObj = model as ModelLike;
  const providerObj = provider as ProviderLike;

  // info enableReasoning：支持 thinking token / reasoning effort 且用户设置了 effort，
  // info 或固定 reasoning 模型（o1/o3 reasoning 始终开启）
  const enableReasoning =
    ((isSupportedThinkingTokenModel(modelObj) || isSupportedReasoningEffortModel(modelObj)) &&
      settings?.reasoning_effort !== undefined) ||
    isFixedReasoningModel(modelObj);

  // info enableWebSearch：用户启用 + 模型支持 web search，
  // info 或 OpenRouter 内建 web search 模型，
  // info 或模型 ID 含 'sonar'（Perplexity 系列）
  const enableWebSearch =
    (!!settings?.enable_web_search && isWebSearchModel(modelObj)) ||
    isOpenRouterBuiltInWebSearchModel(modelObj) ||
    (typeof modelObj.id === 'string' && modelObj.id.includes('sonar'));

  // info enableUrlContext：provider 支持 URL context + 模型为 Gemini/Anthropic（非纯图像生成）
  const urlContextSupported =
    isSupportUrlContextProvider(providerObj) &&
    !isPureGenerateImageModel(modelObj) &&
    (isGeminiModel(modelObj) || isAnthropicModel(modelObj));
  const enableUrlContext = urlContextSupported && Boolean(settings?.enable_url_context);

  // info enableGenerateImage：模型为图像生成模型
  const enableGenerateImage = isGenerateImageModel(modelObj) && Boolean(settings?.enable_image_generation);

  // info isSupportedToolUse：模型支持 function calling
  const isSupportedToolUse = isFunctionCallingModel(modelObj);

  // info streamOutput：用户未显式关闭则启用
  const streamOutput = settings?.stream !== false;

  return {
    enableReasoning,
    enableWebSearch,
    enableUrlContext,
    enableGenerateImage,
    isSupportedToolUse,
    streamOutput,
    // info webSearchPluginConfig 未构建（yuan-platform 有独立 web search 工具实现）
    webSearchPluginConfig: undefined,
  };
}
