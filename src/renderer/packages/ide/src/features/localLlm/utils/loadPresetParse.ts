/**
 * 模型加载预设：文本解析与下拉选项。
 */
import {
  LOCAL_LLM_KV_CACHE_TYPES,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmKvCacheType,
} from '../../../../../../../shared/localLlm/contracts';
import { BACKEND_LABELS } from './labels';
import type { BackendOption } from './loadPresetTypes';

// 解析张量切分比例文本
export function parseTensorSplit(text: string): number[] | undefined {
  // 支持逗号、中文逗号与空白分隔
  const parts = text
    .split(/[,，\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number);
  if (parts.length === 0 || parts.some((part) => !Number.isFinite(part) || part <= 0)) {
    return undefined;
  }
  return parts;
}

// 解析额外参数文本，支持双引号与单引号包裹的片段
export function parseExtraArgs(text: string): string[] {
  const args: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const match of text.matchAll(pattern)) {
    const value = match[1] ?? match[2] ?? match[3] ?? '';
    if (value.length > 0) {
      args.push(value);
    }
  }
  return args;
}

// 生成可用后端下拉选项
export function getBackendOptions(
  capabilities: LocalLlmCapabilitiesResponse | null,
): BackendOption[] {
  // 只列出当前可用的后端
  return (capabilities?.backends ?? [])
    .filter((backend) => backend.available)
    .map((backend) => ({
      value: backend.kind,
      label: BACKEND_LABELS[backend.kind],
    }));
}

// 生成键值缓存量化下拉选项
export function getKvCacheOptions(): Array<{ value: LocalLlmKvCacheType; label: string }> {
  return LOCAL_LLM_KV_CACHE_TYPES.map((type) => ({
    value: type,
    label: type.toUpperCase(),
  }));
}
