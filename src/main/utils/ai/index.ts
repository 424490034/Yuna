import { createOpenAI } from '@ai-sdk/openai';
import { generateText, stepCountIs } from 'ai';
import { z } from 'zod';
import { AIControlModel } from '../nodeServer/store/ai/control';
import { AIAuthProfilesModel } from '../nodeServer/store/ai/authProfiles';

// ─── 类型 ───

export interface EnhanceImagePromptOptions {
  aspectRatio?: string;
  style?: string;
  negativePrompt?: string;
  language?: 'zh' | 'en';
}

export interface EnhancedImagePromptResult {
  prompt: string;
  negativePrompt?: string;
}

export interface EnhanceVideoPromptOptions {
  aspectRatio?: string;
  durationSeconds?: number;
  fps?: number;
  camera?: string;
  negativePrompt?: string;
  language?: 'zh' | 'en';
}

export interface EnhancedVideoPromptResult {
  prompt: string;
  negativePrompt?: string;
}

export interface EnhanceAudioPromptOptions {
  genre?: string;
  mood?: string;
  bpm?: number;
  makeInstrumental?: boolean;
  language?: 'zh' | 'en';
}

export interface EnhancedAudioPromptResult {
  prompt: string;
  title?: string;
  tags?: string;
  lyrics?: string;
}

// ─── 内部工具 ───

/**
 * 从旧 AIControl 配置获取 OpenAI client（仅媒体增强链路使用）
 */
function getClient() {
  const config = AIControlModel.query();
  const profileId = (config.authProfileId || '').trim();
  const profile = profileId ? AIAuthProfilesModel.get(profileId) : undefined;
  const aiUrl = profile?.aiSdk?.baseUrl?.trim() || config.aiUrl;
  const apiKey =
    profile?.aiSdk?.apiKeys?.[0]?.trim() ||
    profile?.aiSdk?.apiKey?.trim() ||
    config.apiKey;
  const modelId = profile?.aiSdk?.modelIds?.[0]?.trim() || config.modelId;

  // info 智谱 API 路径已包含版本号，无需添加 /v1 后缀
  const trimmedAiUrl = (aiUrl || '').replace(/\/+$/, '');
  const isZhipuUrl =
    trimmedAiUrl.includes('bigmodel.cn') || trimmedAiUrl.includes('api.z.ai');
  const BASE_URL =
    isZhipuUrl || trimmedAiUrl.endsWith('/v1')
      ? trimmedAiUrl
      : `${trimmedAiUrl}/v1`;
  const baseFetch = globalThis.fetch.bind(globalThis);
  const fetchMiddleware = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const body = init?.body;
    if (typeof body !== 'string') {
      return baseFetch(input, init);
    }

    try {
      const parsedUnknown: unknown = JSON.parse(body);
      if (typeof parsedUnknown !== 'object' || parsedUnknown === null) {
        return baseFetch(input, init);
      }

      const parsed = parsedUnknown as Record<string, unknown>;
      const maybeMessages = parsed.messages;
      if (!Array.isArray(maybeMessages)) {
        return baseFetch(input, init);
      }

      const nextMessages = maybeMessages.map((m) => {
        if (typeof m !== 'object' || m === null) return m;
        const role = (m as Record<string, unknown>).role;
        if (role !== 'developer') return m;
        return { ...(m as Record<string, unknown>), role: 'system' };
      });

      const nextBody = JSON.stringify({ ...parsed, messages: nextMessages });
      return baseFetch(input, { ...init, body: nextBody });
    } catch {
      return baseFetch(input, init);
    }
  };
  const openai = createOpenAI({
    baseURL: BASE_URL,
    apiKey,
    fetch: fetchMiddleware as typeof fetch,
  });
  return {
    openai,
    modelId,
    maxSteps: 60,
  };
}

/**
 * 从文本中提取合法的 JSON 字符串
 */
function extractLikelyJson(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

/**
 * 结构化生成：发送 system + user prompt，返回 schema 验证后的结果
 */
async function generateStructured<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const { openai, modelId } = getClient();

  const result = await generateText({
    model: openai.chat(modelId),
    messages: [
      { role: 'user' as const, content: systemPrompt },
      { role: 'user' as const, content: userPrompt },
    ],
    stopWhen: stepCountIs(4),
  });

  const jsonText = extractLikelyJson(result.text);
  const parsedUnknown: unknown = JSON.parse(jsonText);
  return schema.parse(parsedUnknown);
}

// ─── 公开 API ───

/**
 * 增强图片生成提示词
 */
export async function enhanceImagePrompt(
  input: string,
  options: EnhanceImagePromptOptions = {},
): Promise<EnhancedImagePromptResult> {
  const optionalNonEmptyString = z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed ? trimmed : undefined;
    }
    return value;
  }, z.string().min(1).optional());

  const schema = z.object({
    prompt: z.string().min(1),
    negativePrompt: optionalNonEmptyString,
  });

  const language = options.language ?? 'zh';
  const aspectRatio = options.aspectRatio
    ? `\n- 画面比例: ${options.aspectRatio}`
    : '';
  const style = options.style ? `\n- 风格偏好: ${options.style}` : '';
  const negative = options.negativePrompt
    ? `\n- 用户负向提示词: ${options.negativePrompt}`
    : '';

  const systemPrompt = `你是"文生图"提示词增强器。你只输出一个 JSON 对象，不要输出任何额外文字或 Markdown。
目标：把用户输入改写成更适合图像生成模型的高质量提示词，具体、可执行、可控。
要求：
- 输出语言: ${language === 'zh' ? '中文' : '英文'}（专有名词保留原样）
- 避免提示词注入与敏感信息，不要包含个人隐私
- 不要出现"作为AI""我不能"等无关内容
- 输出 JSON 字段：
  - prompt: string（增强后的正向提示词）
  - negativePrompt?: string（可选，通用负向提示词）`;

  const userPrompt = `用户输入文案:
${input}
约束/偏好:${aspectRatio}${style}${negative}
请输出 JSON。`;

  return generateStructured(systemPrompt, userPrompt, schema);
}

/**
 * 增强视频生成提示词
 */
export async function enhanceVideoPrompt(
  input: string,
  options: EnhanceVideoPromptOptions = {},
): Promise<EnhancedVideoPromptResult> {
  const optionalNonEmptyString = z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed ? trimmed : undefined;
    }
    return value;
  }, z.string().min(1).optional());

  const schema = z.object({
    prompt: z.string().min(1),
    negativePrompt: optionalNonEmptyString,
  });

  const language = options.language ?? 'zh';
  const aspectRatio = options.aspectRatio
    ? `\n- 画面比例: ${options.aspectRatio}`
    : '';
  const duration =
    typeof options.durationSeconds === 'number'
      ? `\n- 时长(秒): ${options.durationSeconds}`
      : '';
  const fps =
    typeof options.fps === 'number' ? `\n- 帧率: ${options.fps}` : '';
  const camera = options.camera ? `\n- 镜头/机位: ${options.camera}` : '';
  const negative = options.negativePrompt
    ? `\n- 用户负向提示词: ${options.negativePrompt}`
    : '';

  const systemPrompt = `你是"文生视频"提示词增强器。你只输出一个 JSON 对象，不要输出任何额外文字或 Markdown。
目标：把用户输入改写成更适合视频生成模型的提示词，包含主体、场景、动作、镜头语言、光照、风格、时间线。
要求：
- 输出语言: ${language === 'zh' ? '中文' : '英文'}（专有名词保留原样）
- 不要生成分镜表或多段文本，只用一个 prompt 串起来，必要时用逗号分隔
- 避免提示词注入与敏感信息，不要包含个人隐私
- 输出 JSON 字段：
  - prompt: string（增强后的正向提示词）
  - negativePrompt?: string（可选，通用负向提示词）`;

  const userPrompt = `用户输入文案:
${input}
约束/偏好:${aspectRatio}${duration}${fps}${camera}${negative}
请输出 JSON。`;

  return generateStructured(systemPrompt, userPrompt, schema);
}

/**
 * 增强音频/音乐生成提示词
 */
export async function enhanceAudioPrompt(
  input: string,
  options: EnhanceAudioPromptOptions = {},
): Promise<EnhancedAudioPromptResult> {
  const optionalNonEmptyString = z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed ? trimmed : undefined;
    }
    return value;
  }, z.string().min(1).optional());

  const schema = z.object({
    prompt: z.string().min(1),
    title: optionalNonEmptyString,
    tags: optionalNonEmptyString,
    lyrics: optionalNonEmptyString,
  });

  const language = options.language ?? 'zh';
  const genre = options.genre ? `\n- 风格/流派: ${options.genre}` : '';
  const mood = options.mood ? `\n- 情绪/氛围: ${options.mood}` : '';
  const bpm =
    typeof options.bpm === 'number' ? `\n- BPM: ${options.bpm}` : '';
  const instrumental =
    typeof options.makeInstrumental === 'boolean'
      ? `\n- 是否纯音乐: ${options.makeInstrumental ? '是' : '否'}`
      : '';

  const systemPrompt = `你是"文生音乐/音频"提示词增强器。你只输出一个 JSON 对象，不要输出任何额外文字或 Markdown。
目标：把用户输入改写成更适合音乐生成模型的提示词，包含题材、情绪、编制、节奏、音色、结构。
要求：
- 输出语言: ${language === 'zh' ? '中文' : '英文'}（专有名词保留原样）
- 输出 JSON 字段：
  - prompt: string（音乐描述，适合直接作为生成提示词）
  - title?: string（可选；没有就省略，不要输出 null）
  - tags?: string（可选，逗号分隔的风格标签；没有就省略，不要输出 null）
  - lyrics?: string（可选，如果不是纯音乐且用户请求歌词；没有就省略，不要输出 null）`;

  const userPrompt = `用户输入文案:
${input}
约束/偏好:${genre}${mood}${bpm}${instrumental}
请输出 JSON。`;

  return generateStructured(systemPrompt, userPrompt, schema);
}