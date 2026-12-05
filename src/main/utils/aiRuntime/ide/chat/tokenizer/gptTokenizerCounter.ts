/**
 * OpenAI 族本地精确计数后端
 *
 * 词表随依赖包分发（o200k_base / cl100k_base），零下载、零网络。
 * 计数口径：逐段计数求和，段内不插入任何模板符号。
 */
import { countTokens as countTokensCl100k } from 'gpt-tokenizer/encoding/cl100k_base';
import { countTokens as countTokensO200k } from 'gpt-tokenizer/encoding/o200k_base';
import { isNativeEnabled } from '../../../native/nativeFeatureFlags';
import { countTokens as nativeCountTokens } from '../../../native/nativeTokenCore';
import type { DiffEncodingName } from '../../../native/nativeTypes';
import type { TokenCountContext, TokenCounterBackend } from './tokenizerTypes';

/** 词表编码名 */
export type GptEncodingName = 'o200k_base' | 'cl100k_base';

/** 本地词表编码到原生编码的映射 */
const NATIVE_ENCODING: Record<GptEncodingName, DiffEncodingName> = {
  o200k_base: 'O200kBase',
  cl100k_base: 'Cl100kBase',
};

/** 新代模型前缀（使用 o200k_base 词表） */
const O200K_MODEL_PREFIXES = ['gpt-4o', 'gpt-4.1', 'gpt-5', 'o1', 'o3', 'o4'];

/** 旧代模型前缀（使用 cl100k_base 词表） */
const CL100K_MODEL_PREFIXES = ['gpt-4', 'gpt-3.5', 'gpt-3'];

/**
 * 归一化模型 id（取路径末段并转小写）
 */
function normalizeModelId(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase();
  const segments = trimmed.split('/');
  return segments[segments.length - 1] ?? trimmed;
}

/**
 * 判断模型 id 是否命中给定前缀集合
 */
function matchPrefix(normalized: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => normalized.startsWith(prefix));
}

/**
 * 解析模型应使用的词表编码
 *
 * 新代（gpt-4o / gpt-4.1 / gpt-5 / o1 / o3 / o4）用 o200k_base；
 * 旧代（gpt-4 / gpt-3.5）用 cl100k_base；其余 OpenAI 族默认 o200k_base。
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
 * 取指定编码的计数函数
 */
function resolveCounter(encoding: GptEncodingName): (text: string) => number {
  return encoding === 'cl100k_base'
    ? (text: string): number => countTokensCl100k(text)
    : (text: string): number => countTokensO200k(text);
}

/**
 * 尝试原生计数；开关关闭或原生不可用返回 null
 */
function tryNativeCount(texts: readonly string[], encoding: GptEncodingName): number | null {
  if (!isNativeEnabled('token')) return null;
  try {
    return nativeCountTokens([...texts], NATIVE_ENCODING[encoding]);
  } catch {
    return null;
  }
}

/**
 * OpenAI 族本地精确计数后端
 */
export const gptTokenizerCounter: TokenCounterBackend = {
  /** 后端标识 */
  id: 'gpt-tokenizer',
  /** 可服务的编码族 */
  families: ['openai'],
  /** 计量层级 */
  level: 'local-exact',
  /**
   * 词表随包分发，无需下载，恒可用
   */
  isAvailable(_context?: TokenCountContext): boolean {
    return true;
  },
  /**
   * 逐段计数求和
   */
  count(texts: readonly string[], context: TokenCountContext): number {
    const encoding = resolveGptEncoding(context.modelId);
    const nativeTotal = tryNativeCount(texts, encoding);
    if (nativeTotal !== null) return nativeTotal;
    const counter = resolveCounter(encoding);
    let total = 0;
    for (const text of texts) {
      total += counter(text);
    }
    return total;
  },
};
