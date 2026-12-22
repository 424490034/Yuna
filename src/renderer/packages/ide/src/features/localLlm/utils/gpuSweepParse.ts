/**
 * GPU 扫描候选值解析：层数、KV 缓存类型、批次大小与 CPU MoE 模式。
 */
import type { LocalLlmCpuMoeMode, LocalLlmKvCacheType } from '../../../../../../../shared/localLlm/contracts';
import {
  LOCAL_LLM_CPU_MOE_MODES,
  LOCAL_LLM_KV_CACHE_TYPES,
} from '../../../../../../../shared/localLlm/contracts';

// 按逗号 / 空白切分候选文本
function splitValues(input: string): string[] {
  return input
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

// 解析候选层数：去重后 1–8 个、0–200
export function parseCandidates(input: string): number[] | null {
  const values = splitValues(input).map((part) => Number(part));
  if (
    values.length === 0 ||
    values.length > 8 ||
    values.some((value) => !Number.isInteger(value) || value < 0 || value > 200)
  ) {
    return null;
  }
  return [...new Set(values)];
}

// 解析 KV 缓存类型候选；空文本表示不增加这一维
export function parseKvCacheTypes(input: string): LocalLlmKvCacheType[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = splitValues(input);
  if (values.some((value) => !LOCAL_LLM_KV_CACHE_TYPES.includes(value as LocalLlmKvCacheType))) {
    return null;
  }
  return [...new Set(values)] as LocalLlmKvCacheType[];
}

// 解析批次大小候选；空文本表示不增加这一维
export function parseBatchSizes(input: string): number[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = splitValues(input).map((part) => Number(part));
  if (
    values.length === 0 ||
    values.some((value) => !Number.isInteger(value) || value < 1 || value > 65536)
  ) {
    return null;
  }
  return [...new Set(values)];
}

// 解析 CPU MoE 模式候选；空文本表示不增加这一维
export function parseCpuMoeModes(input: string): LocalLlmCpuMoeMode[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = splitValues(input);
  if (values.some((value) => !LOCAL_LLM_CPU_MOE_MODES.includes(value as LocalLlmCpuMoeMode))) {
    return null;
  }
  return [...new Set(values)] as LocalLlmCpuMoeMode[];
}
