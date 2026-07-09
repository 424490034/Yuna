// info 模型谓词函数库
// info 同步自 cherry-studio src/shared/utils/model.ts（子集）
// info 提供 A2/A3/A4/A6 所需的模型类型推断与能力判定
// info 适配差异：
// info   - cherry-studio 基于完整 Model schema 字段判定，yuan-platform 基于 model.id 字符串匹配
// info   - 保留与 cherry-studio 一致的函数签名与语义
// info   - 谓词函数接受 modelId 字符串或 model 对象，灵活适配两种调用方式

// info 模型对象的最小契约（避免 any，使用 Record<string, unknown>）
export type ModelLike = { id?: string; name?: string } & Record<string, unknown>;

// info Provider 对象的最小契约
export type ProviderLike = { id?: string; presetProviderId?: string } & Record<string, unknown>;

// info 提取模型 ID 的小写形式用于匹配
function getModelIdLower(model: ModelLike | string | undefined): string {
  if (!model) return '';
  if (typeof model === 'string') return model.toLowerCase();
  const id = model.id ?? model.name ?? '';
  return String(id).toLowerCase();
}

// info 提取 provider id 的小写形式
function getProviderIdLower(provider: ProviderLike | undefined): string {
  if (!provider) return '';
  const id = provider.id ?? provider.presetProviderId ?? '';
  return String(id).toLowerCase();
}

// ──────────────── 厂商家族判定 ────────────────

// info 是否为 Anthropic/Claude 模型
export function isAnthropicModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('claude') || id.includes('anthropic');
}

// info 是否为 Gemini 模型
export function isGeminiModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('gemini');
}

// info 是否为 Gemini 3.x 模型
export function isGemini3Model(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('gemini-3') || id.includes('gemini3');
}

// info 是否为 OpenAI 模型（GPT/o-series）
export function isOpenAIModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('gpt') ||
    id.includes('o1') ||
    id.includes('o3') ||
    id.includes('o4') ||
    id.includes('o5') ||
    id.startsWith('openai/')
  );
}

// info 是否为 Grok/xAI 模型
export function isGrokModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('grok');
}

// info 是否为 Qwen 模型
export function isQwenModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('qwen');
}

// info 是否为 DeepSeek 模型
export function isDeepSeekModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('deepseek');
}

// info 是否为 Doubao 模型
export function isDoubaoModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('doubao') || id.includes('seed');
}

// info 是否为 Mistral 模型
export function isMistralModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('mistral') || id.includes('mixtral');
}

// ──────────────── Claude 系列细分判定 ────────────────

// info 是否为 Claude 4 系列模型（4.5/4.6/4.7）
export function isClaude4SeriesModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('claude-4') ||
    id.includes('claude4') ||
    id.includes('claude-sonnet-4') ||
    id.includes('claude-opus-4')
  );
}

// info 是否为 Claude 4.5 reasoning 模型（支持 interleaved thinking）
export function isClaude45ReasoningModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  // info Claude 4.5 Sonnet/Opus 支持 interleaved thinking + tool use
  return (
    id.includes('claude-sonnet-4-5') ||
    id.includes('claude-opus-4-5') ||
    id.includes('claude-4-5')
  );
}

// info 是否为 Claude 4.6 系列模型（adaptive thinking，无 budgetTokens）
export function isClaude46SeriesModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('claude-sonnet-4-6') ||
    id.includes('claude-opus-4-6') ||
    id.includes('claude-4-6')
  );
}

// info 是否为 Claude 4.7 系列模型（拒绝采样参数）
export function isClaude47SeriesModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('claude-sonnet-4-7') ||
    id.includes('claude-opus-4-7') ||
    id.includes('claude-4-7')
  );
}

// info 是否为 Claude reasoning 模型（支持 thinking）
export function isClaudeReasoningModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('claude-3-7') ||
    id.includes('claude-sonnet-4') ||
    id.includes('claude-opus-4') ||
    id.includes('claude-4')
  );
}

// info 是否为支持 thinking token 的 Claude 模型
export function isSupportedThinkingTokenClaudeModel(
  model: ModelLike | string | undefined,
): boolean {
  return isClaudeReasoningModel(model);
}

// ──────────────── 通用能力判定 ────────────────

// info 是否为支持 thinking token 的模型（Claude/Gemini/Qwen/DeepSeek 等）
export function isSupportedThinkingTokenModel(
  model: ModelLike | string | undefined,
): boolean {
  return (
    isSupportedThinkingTokenClaudeModel(model) ||
    isSupportedThinkingTokenGeminiModel(model) ||
    isSupportedThinkingTokenQwenModel(model) ||
    isSupportedThinkingTokenDeepSeekModel(model) ||
    isSupportedThinkingTokenDoubaoModel(model)
  );
}

// info 是否为支持 reasoning_effort 的模型（OpenAI o-series/GPT-5/Grok 等）
export function isSupportedReasoningEffortModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return (
    isOpenAIReasoningModel(model) ||
    isSupportedReasoningEffortGrokModel(model) ||
    id.includes('gpt-5') ||
    id.includes('o1') ||
    id.includes('o3') ||
    id.includes('o4') ||
    id.includes('o5')
  );
}

// info 是否为固定 reasoning 模型（reasoning 始终开启，如 OpenAI o1/o3）
export function isFixedReasoningModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  // info o1/o3 系列 reasoning 始终开启无法关闭
  return (
    (id.includes('o1') || id.includes('o3') || id.includes('o4')) &&
    !id.includes('o1-mini') &&
    !id.includes('o1-preview')
  );
}

// info 是否为 OpenAI reasoning 模型
export function isOpenAIReasoningModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    (id.includes('o1') || id.includes('o3') || id.includes('o4') || id.includes('o5')) &&
    !id.includes('o1-mini') &&
    !id.includes('o1-preview')
  );
}

// info 是否为支持 thinking token 的 Gemini 模型
export function isSupportedThinkingTokenGeminiModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('gemini-2') ||
    id.includes('gemini-3') ||
    id.includes('gemini-flash') ||
    id.includes('gemini-pro')
  );
}

// info 是否为支持 thinking token 的 Qwen 模型
export function isSupportedThinkingTokenQwenModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  if (!id.includes('qwen')) return false;
  // info 排除不支持 thinking 的 Qwen 版本
  return (
    !id.includes('qwen3.5') &&
    !id.includes('qwen3-7') &&
    !id.includes('qwen3-8') &&
    !id.includes('qwen3-9')
  );
}

// info 是否为支持 thinking token 的 DeepSeek 模型
export function isSupportedThinkingTokenDeepSeekModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('deepseek-r') || id.includes('deepseek-v') || id.includes('deepseek-reasoner');
}

// info 是否为支持 thinking token 的 Doubao 模型
export function isSupportedThinkingTokenDoubaoModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('doubao') && (id.includes('thinking') || id.includes('seed'));
}

// info 是否为支持 reasoning_effort 的 Grok 模型
export function isSupportedReasoningEffortGrokModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('grok-4') || id.includes('grok4');
}

// info 是否为 function calling 模型
export function isFunctionCallingModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  // info 绝大多数现代聊天模型支持 function calling
  // info 仅排除已知的纯文本/embedding 模型
  return (
    !id.includes('embedding') &&
    !id.includes('rerank') &&
    !id.includes('tts') &&
    !id.includes('stt') &&
    !id.includes('whisper') &&
    !id.includes('image-') &&
    !id.includes('-image') &&
    !id.includes('dall-e') &&
    !id.includes('stable-diffusion')
  );
}

// info 是否为 web search 模型（如 Perplexity Sonar）
export function isWebSearchModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return id.includes('sonar') || id.includes('web-search') || id.includes('online');
}

// info 是否为 OpenRouter 内建 web search 模型
export function isOpenRouterBuiltInWebSearchModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('sonar') || id.includes(':online');
}

// info 是否为图像生成模型
export function isGenerateImageModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('dall-e') ||
    id.includes('stable-diffusion') ||
    id.includes('image-generation') ||
    id.includes('flux')
  );
}

// info 是否为纯图像生成模型（不支持聊天）
export function isPureGenerateImageModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return (
    id.includes('dall-e') ||
    id.includes('stable-diffusion') ||
    id.includes('flux') ||
    id.includes('image-generation')
  );
}

// ──────────────── 采样参数支持判定 ────────────────

// info 是否支持 temperature 参数
export function isSupportTemperatureModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  // info o1-preview/o1-mini 不支持 temperature
  if (id.includes('o1-preview') || id.includes('o1-mini')) return false;
  return true;
}

// info 是否支持 topP 参数
export function isSupportTopPModel(model: ModelLike | string | undefined): boolean {
  const id = getModelIdLower(model);
  if (id.includes('o1-preview') || id.includes('o1-mini')) return false;
  return true;
}

// info 是否为 temperature/topP 互斥模型（如某些 Grok 模型）
export function isTemperatureTopPMutuallyExclusiveModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('grok');
}

// info 是否为 temperature 上限为 1 的模型
export function isMaxTemperatureOneModel(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  // info GPT-5 系列等模型 temperature 上限为 1
  return id.includes('gpt-5') || id.includes('o3') || id.includes('o4');
}

// info 是否为支持 flex service tier 的模型
export function isSupportedFlexServiceTier(
  model: ModelLike | string | undefined,
): boolean {
  const id = getModelIdLower(model);
  return id.includes('gpt-5') || id.includes('o3') || id.includes('o4');
}

// ──────────────── Provider 判定 ────────────────

// info 是否为 AWS Bedrock provider
export function isAwsBedrockProvider(provider: ProviderLike | undefined): boolean {
  const id = getProviderIdLower(provider);
  return id === 'bedrock' || id.includes('aws');
}

// info 是否为 Vertex AI provider
export function isVertexProvider(provider: ProviderLike | undefined): boolean {
  const id = getProviderIdLower(provider);
  return id === 'vertex' || id.includes('vertex');
}

// info 是否为 AI Gateway provider
export function isAIGatewayProvider(provider: ProviderLike | undefined): boolean {
  const id = getProviderIdLower(provider);
  return id === 'gateway' || id.includes('gateway');
}

// info 是否为支持 URL Context 的 provider
export function isSupportUrlContextProvider(
  provider: ProviderLike | undefined,
): boolean {
  const id = getProviderIdLower(provider);
  return id === 'anthropic' || id === 'google' || id === 'vertex';
}

// ──────────────── Token Limit 查找 ────────────────

// info 思考 token 限制表（模型 ID → {min, max}）
// info 同步自 cherry-studio THINKING_TOKEN_MAP 子集
const THINKING_TOKEN_MAP: Record<string, { min: number; max: number }> = {
  // info Gemini 系列
  'gemini-2.5-flash': { min: 512, max: 24576 },
  'gemini-2.5-pro': { min: 512, max: 32768 },
  'gemini-3-flash': { min: 512, max: 24576 },
  'gemini-3-pro': { min: 512, max: 32768 },
  // info Claude 系列
  'claude-3-7-sonnet': { min: 1024, max: 64000 },
  'claude-sonnet-4': { min: 1024, max: 64000 },
  'claude-opus-4': { min: 1024, max: 64000 },
  'claude-sonnet-4-5': { min: 1024, max: 64000 },
  'claude-opus-4-5': { min: 1024, max: 64000 },
  // info Qwen 系列
  'qwen3': { min: 1024, max: 16384 },
  'qwen3-235b': { min: 1024, max: 16384 },
  // info DeepSeek 系列
  'deepseek-r1': { min: 1024, max: 32768 },
  'deepseek-v3.1': { min: 1024, max: 32768 },
  // info Doubao 系列
  'doubao-seed-1-8': { min: 1024, max: 16384 },
};

// info 查找模型的 thinking token 限制
// info 同步自 cherry-studio findTokenLimit
export function findTokenLimit(
  modelId: string,
): { min: number; max: number } | undefined {
  const lower = modelId.toLowerCase();
  // info 精确匹配
  if (THINKING_TOKEN_MAP[lower]) return THINKING_TOKEN_MAP[lower];
  // info 前缀匹配（取第一个匹配的 key）
  for (const [key, limit] of Object.entries(THINKING_TOKEN_MAP)) {
    if (lower.startsWith(key) || lower.includes(key)) return limit;
  }
  return undefined;
}
