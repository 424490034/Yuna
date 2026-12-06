/**
 * OpenAI 族本地精确计数后端。
 *
 * 计数由 Rust native token 能力完成，词表随 addon 分发，不依赖网络。
 * 编码按模型族选择 o200k_base / cl100k_base。
 */
import { countTokens as nativeCountTokens } from '../../../native/nativeTokenCore';
import type { DiffEncodingName } from '../../../native/nativeTypes';
import type { TokenCountContext, TokenCounterBackend } from './tokenizerTypes';

/** 词表编码名 */
export type GptEncodingName = 'o200k_base' | 'cl100k_base';

/** 本地词表编码到 native 编码的映射 */
const NATIVE_ENCODING: Record<GptEncodingName, DiffEncodingName> = {
  o200k_base: 'O200kBase',
  cl100k_base: 'Cl100kBase',
};

/** 新代模型前缀（使用 o200k_base 词表） */
const O200K_MODEL_PREFIXES = ['gpt-4o', 'gpt-4.1', 'gpt-5', 'o1', 'o3', 'o4'];

/** 旧代模型前缀（使用 cl100k_base 词表） */
const CL100K_MODEL_PREFIXES = ['gpt-4', 'gpt-3.5', 'gpt-3'];

/**
 * 归一化模型 id：取路径末段并转小写。
 */
function normalizeModelId(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase();
  const segments = trimmed.split('/');
  return segments[segments.length - 1] ?? trimmed;
}

/**
 * 判断模型 id 是否命中给定前缀集合。
 */
function matchPrefix(normalized: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => normalized.startsWith(prefix));
}

/**
 * 解析模型应使用的词表编码。
 *
 * 新代（gpt-4o / gpt-4.1 / gpt-5 / o1 / o3 / o4）用 o200k_base；
 * 旧代（gpt-4 / gpt-3.5）用 cl100k_base；其余 OpenAI 默认 o200k_base。
 */
export function resolveGptEncoding(modelId: string): GptEncodingName {
  const normalized = normalizeModelId(modelId);
  if (matchPrefix(normalized, O200K_MODEL_PREFIXES)) {
    return 'o200k_base';
  }
  if (matchPrefix(normalized, CL100K_MODEL_PREFIXES)) {
    return 'cl100k_base';
  }
  return 'o200k_base';
}

/**
 * OpenAI 族本地精确计数后端。
 */
export const gptTokenizerCounter: TokenCounterBackend = {
  /** 后端标识 */
  id: 'gpt-tokenizer',
  /** 可服务的文本族 */
  families: ['openai'],
  /** 精确度层级 */
  level: 'local-exact',
  /**
   * 词表按字符编码即可服务，无额外条件。
   */
  isAvailable(_context?: TokenCountContext): boolean {
    return true;
  },
  /**
   * 逐段计算 token 数。
   */
  count(texts: readonly string[], context: TokenCountContext): number {
    const encoding = resolveGptEncoding(context.modelId);
    if (texts.length === 0) return 0;
    return nativeCountTokens([...texts], NATIVE_ENCODING[encoding]);
  },
};
