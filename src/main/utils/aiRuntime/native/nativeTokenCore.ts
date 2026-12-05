/**
 * 原生 token 适配层：模型 → 编码映射、编码可用性探测与计数回退。
 *
 * 原生只支持部分编码，缺失时抛 EncodingUnavailable，由调用方回退本地词表。
 */

import { getNativeApi } from './nativeAddonLoader';
import { PiNativesError, type DiffEncodingName, type NativeApi } from './nativeTypes';

/** 规范模型 id：取路径末段并转小写 */
function normalizeModelId(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase();
  const segments = trimmed.split('/');
  return segments[segments.length - 1] ?? trimmed;
}

/** 模型 id 映射到原生编码，未知返回 null */
export function mapModelToEncoding(modelId: string): DiffEncodingName | null {
  const id = normalizeModelId(modelId);
  if (/^(gpt-4o|gpt-4\.1|gpt-5|o1|o3|o4)/.test(id)) return 'O200kBase';
  if (/^(gpt-4|gpt-3\.5|gpt-3)/.test(id)) return 'Cl100kBase';
  if (/claude/.test(id)) {
    if (/opus[-_. ]?(5|v5)/.test(id)) return 'ClaudeV5';
    if (/opus[-_. ]?4\.[789]/.test(id)) return 'ClaudeV47';
    if (/sonnet|fable/.test(id)) return 'ClaudeV5Sonnet';
    return 'ClaudeV3';
  }
  if (/^qwen3/.test(id)) return 'Qwen3';
  if (/^qwen2|mimo/.test(id)) return 'Qwen2';
  if (/deepseek/.test(id)) return 'DeepSeekV3';
  if (/kimi|moonshot/.test(id)) return 'KimiK2';
  if (/glm|chatglm/.test(id)) return 'Glm5';
  if (/jev/.test(id)) return 'Jev';
  if (/minimax/.test(id)) return 'MiniMax';
  if (/llama-?4|muse/.test(id)) return 'Llama4';
  if (/gemini[-_. ]?4/.test(id)) return 'Gemini4';
  if (/gemini[-_. ]?3\.[15]/.test(id)) return 'Gemma4';
  if (/gemini/.test(id)) return 'Gemma3';
  return null;
}

/** 读取原生运行期编码表 */
function readEncodingTable(api: NativeApi): Record<string, unknown> | null {
  const table = (api as unknown as { Encoding?: unknown }).Encoding;
  return typeof table === 'object' && table !== null ? (table as Record<string, unknown>) : null;
}

/** 判断编码在当前原生产物中是否可用 */
export function isEncodingAvailable(encoding: DiffEncodingName): boolean {
  try {
    const api = getNativeApi('token');
    const table = readEncodingTable(api);
    return table !== null && typeof table[encoding] === 'string';
  } catch {
    return false;
  }
}

/** 校验 token 入参 */
function requireTokenInput(input: string | string[]): void {
  if (typeof input === 'string') return;
  if (Array.isArray(input) && input.every((item) => typeof item === 'string')) return;
  throw new PiNativesError('BadRequest', 'input 必须为字符串或字符串数组');
}

/** 用原生计数；编码缺失或模块不可用抛错 */
export function countTokens(input: string | string[], encoding: DiffEncodingName = 'O200kBase'): number {
  requireTokenInput(input);
  if (!isEncodingAvailable(encoding)) {
    throw new PiNativesError('EncodingUnavailable', `原生编码不可用：${encoding}`);
  }
  return getNativeApi('token').countTokens(input, encoding);
}

/** 原生计数失败时按元素求和回退 */
export function countTokensWithFallback(
  input: string | string[],
  encoding: DiffEncodingName,
  fallback: (text: string, encoding: DiffEncodingName) => number,
): number {
  try {
    return countTokens(input, encoding);
  } catch {
    const texts = Array.isArray(input) ? input : [input];
    return texts.reduce((sum, text) => sum + fallback(text, encoding), 0);
  }
}
