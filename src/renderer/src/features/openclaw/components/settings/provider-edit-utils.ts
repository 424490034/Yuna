/**
 * Provider 编辑表单共享工具
 * 供 ProvidersSettings 与 ProviderEditDrawer 复用的纯函数与类型
 */
import type { ProviderAccount } from '../../stores/providers';
import type { ProviderType } from '../../lib/providers';

/* coding plan 模式 */
export type CodePlanMode = 'apikey' | 'codeplan';

/* coding plan 预设 */
export interface CodePlanPreset {
  /* 预设端点 */
  baseUrl: string;
  /* 预设模型 id */
  modelId: string;
}

/* 去重并过滤空项的备用提供商 id 列表 */
export function normalizeFallbackProviderIds(ids?: string[]): string[] {
  return Array.from(new Set((ids ?? []).filter(Boolean)));
}

/* 判断备用提供商 id 列表是否等价（顺序无关） */
export function fallbackProviderIdsEqual(
  a?: string[],
  b?: string[],
): boolean {
  const left = normalizeFallbackProviderIds(a).sort();
  const right = normalizeFallbackProviderIds(b).sort();
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

/* 去重并过滤空项的备用模型列表 */
export function normalizeFallbackModels(models?: string[]): string[] {
  return Array.from(
    new Set((models ?? []).map((model) => model.trim()).filter(Boolean)),
  );
}

/* 判断备用模型列表是否等价（顺序相关） */
export function fallbackModelsEqual(a?: string[], b?: string[]): boolean {
  const left = normalizeFallbackModels(a);
  const right = normalizeFallbackModels(b);
  return (
    left.length === right.length &&
    left.every((model, index) => model === right[index])
  );
}

/* 按协议族返回基础 URL 占位提示 */
export function getProtocolBaseUrlPlaceholder(
  apiProtocol: ProviderAccount['apiProtocol'],
): string {
  if (apiProtocol === 'anthropic-messages') {
    return 'https://api.example.com/anthropic';
  }
  return 'https://api.example.com/v1';
}

/* 读取 headers 中的 User-Agent 值 */
export function getUserAgentHeader(
  headers?: Record<string, string>,
): string {
  if (!headers) return '';
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'user-agent') {
      return value;
    }
  }
  return '';
}

/* 将自定义 User-Agent 合并回 headers（移除旧值后按需写入） */
export function mergeHeadersWithUserAgent(
  headers: Record<string, string> | undefined,
  userAgent: string,
): Record<string, string> {
  const next = Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      ([key]) => key.toLowerCase() !== 'user-agent',
    ),
  );
  const normalizedUserAgent = userAgent.trim();
  if (normalizedUserAgent) {
    next['User-Agent'] = normalizedUserAgent;
  }
  return next;
}

/* 判断当前端点/模型是否命中 coding plan 预设 */
export function isCodePlanMode(
  baseUrl: string | undefined,
  modelId: string | undefined,
  codePlanPresetBaseUrl?: string,
  codePlanPresetModelId?: string,
): boolean {
  if (!codePlanPresetBaseUrl || !codePlanPresetModelId) return false;
  return (
    (baseUrl || '').trim() === codePlanPresetBaseUrl &&
    (modelId || '').trim() === codePlanPresetModelId
  );
}

/* 判断是否展示 User-Agent 字段（仅自定义提供商） */
export function shouldShowUserAgentField(account: ProviderAccount): boolean {
  return account.vendorId === 'custom';
}

/* 判断新增提供商时是否展示 User-Agent 字段 */
export function shouldShowUserAgentFieldForNewProvider(
  providerType: ProviderType | null,
): boolean {
  return providerType === 'custom';
}
