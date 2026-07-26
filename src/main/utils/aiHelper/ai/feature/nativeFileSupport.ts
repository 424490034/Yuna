// info Native File Support
// info  src/main/utils/aiHelper/ai/feature/nativeFileSupport.ts
// info 解析 (provider, model) 接受的原生用户消息文件输入模态
// info 原生模态作为真实文件部分内联，其他模态以提取文本/OCR 形式发送
// info 图像/音频/视频基于模型能力判定；PDF 额外要求第一方协议支持

import {
  isAnthropicModel,
  isGeminiModel,
  type ModelLike,
  type ProviderLike,
} from '../../../aiRuntime/core/modelPredicates';

// info 原生文件支持结果
export interface NativeFileSupport {
  // info 是否接受原生图像输入
  readonly image: boolean;
  // info 是否接受原生 PDF 输入
  readonly pdf: boolean;
  // info 是否接受原生音频输入
  readonly audio: boolean;
  // info 是否接受原生视频输入
  readonly video: boolean;
}

// info 第一方协议集合（接受原生文件用户消息输入）
const NATIVE_FILE_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'openai',
  'anthropic',
  'google',
  'azure',
  'azure-responses',
  'google-vertex',
  'bedrock',
  'anthropic-vertex',
]);

// info 已知无法处理原生文件部分的 Provider（强制文本提取）
const FORCE_TEXT_PROVIDER_IDS: ReadonlySet<string> = new Set(['qiniu']);

// info 判断是否为第一方文件 Provider
function isFirstPartyFileProvider(
  provider: ProviderLike,
  aiSdkProviderId: string,
): boolean {
  const providerId = provider.id ?? provider.presetProviderId ?? '';

  if (
    FORCE_TEXT_PROVIDER_IDS.has(providerId) ||
    (provider.presetProviderId != null &&
      FORCE_TEXT_PROVIDER_IDS.has(provider.presetProviderId))
  ) {
    return false;
  }

  return NATIVE_FILE_PROVIDER_IDS.has(aiSdkProviderId);
}

// info 是否为 OpenAI LLM 模型（GPT/o-series，非 embedding/image）
function isOpenAILLMModel(model: ModelLike): boolean {
  const id = String(model.id ?? model.name ?? '').toLowerCase();

  return (
    (id.includes('gpt') ||
      id.includes('o1') ||
      id.includes('o3') ||
      id.includes('o4') ||
      id.includes('o5') ||
      id.startsWith('openai/')) &&
    !id.includes('embedding') &&
    !id.includes('dall-e')
  );
}

// info 从模型 capabilities 数组中查找指定能力
function hasCapability(
  model: ModelLike,
  matcher: (capability: string) => boolean,
): boolean {
  const capabilities = model.capabilities;
  if (!Array.isArray(capabilities)) return false;

  return capabilities.some((c) => {
    const s = String(c).toLowerCase();

    return matcher(s);
  });
}

// info 是否为视觉模型（支持图像输入）
function isVisionModel(model: ModelLike): boolean {
  if (hasCapability(model, (s) => s.includes('vision') || s.includes('image'))) {
    return true;
  }

  // info 回退：基于模型 ID 推断
  const id = String(model.id ?? model.name ?? '').toLowerCase();

  return (
    id.includes('gpt-4o') ||
    id.includes('claude') ||
    id.includes('gemini') ||
    id.includes('vision')
  );
}

// info 是否为音频模型（支持音频输入）
function isAudioModel(model: ModelLike): boolean {
  // info 仅基于 capabilities 数组判定，避免模型 ID 误判
  return hasCapability(model, (s) => s.includes('audio') || s.includes('listening'));
}

// info 是否为视频模型（支持视频输入）
function isVideoModel(model: ModelLike): boolean {
  // info 仅基于 capabilities 数组判定，避免模型 ID 误判
  return hasCapability(model, (s) => s.includes('video'));
}

// info 判断是否支持原生 PDF 输入
function supportsNativePdf(
  provider: ProviderLike,
  model: ModelLike,
  aiSdkProviderId: string,
): boolean {
  if (!isFirstPartyFileProvider(provider, aiSdkProviderId)) return false;

  if (
    aiSdkProviderId === 'openai' ||
    aiSdkProviderId === 'azure' ||
    aiSdkProviderId === 'azure-responses'
  ) {
    return isOpenAILLMModel(model);
  }

  if (
    aiSdkProviderId === 'anthropic' ||
    aiSdkProviderId === 'anthropic-vertex' ||
    aiSdkProviderId === 'bedrock'
  ) {
    return isAnthropicModel(model);
  }

  if (aiSdkProviderId === 'google' || aiSdkProviderId === 'google-vertex') {
    return isGeminiModel(model);
  }

  return true;
}

// info 解析原生文件支持
// info 根据 (provider, model, aiSdkProviderId) 派生各模态的原生输入能力
export function resolveNativeFileSupport(
  provider: ProviderLike,
  model: ModelLike,
  aiSdkProviderId: string,
): NativeFileSupport {
  return {
    image: isVisionModel(model),
    pdf: supportsNativePdf(provider, model, aiSdkProviderId),
    audio: isAudioModel(model),
    video: isVideoModel(model),
  };
}
