// info App 级 Provider 类型合并
// info 整合 aiSdkProviderId 模块的能力，提供 aiRuntime/core 内的类型入口
// info 设计：
// info   - 复用 aiHelper/ai/provider/aiSdkProviderId 中已实现的 extensionRegistry 映射
// info   - 提供 AppProviderId / AppProviderSettingsMap / appProviderIds 等类型与常量
// info   - 作为 aiRuntime/core/types 的入口（避免与 aiHelper/ai/types/merged 形成两套实现）

import type { ProviderOptions } from '@ai-sdk/provider-utils';
import {
  appProviderIds as delegateAppProviderIds,
  getAppProviderIdsList,
  isKnownProviderId,
  resolveAppProviderId,
} from '../../../aiHelper/ai/types/merged';

// info App 层 Provider ID（字符串联合，最终值为 extensionRegistry 注册的 name/variant）
export type AppProviderId = string;

// info App Provider Settings Map（每 provider 的配置形态）
// info 类型层面为部分 Record；运行时由 extensionRegistry 校验
export type AppProviderSettingsMap = Record<string, unknown>;

// info 运行时配置（最小契约：apikey/baseURL + provider options）
export interface AppRuntimeConfig {
  // info API key
  apiKey?: string;
  // info API base URL
  baseURL?: string;
  // info 自定义请求头
  headers?: Record<string, string>;
  // info Provider options（vendor bag）
  providerOptions?: ProviderOptions;
  // info 启用/禁用的插件名
  plugins?: string[];
  // info Provider 标识
  provider?: AppProviderId;
}

// info App Provider ID 入口（代理 aiSdkProviderId 模块，签名兼容）
export const appProviderIds = {
  // info 按 id 解析（支持别名/变体），未知回退到 openai-compatible
  get: (id: string): AppProviderId => resolveAppProviderId(id),
  // info 判断 id 是否已注册
  has: (id: string): boolean => isKnownProviderId(id),
  // info 获取所有唯一 provider id 列表
  list: (): string[] => getAppProviderIdsList(),
  // info 获取完整映射表（id → canonical id）
  all: (): Record<string, string> => delegateAppProviderIds.all(),
  // info 清除缓存（测试用）
  clear: (): void => delegateAppProviderIds.clear(),
} as const;

// info 判断 id 是否为已注册的 provider
export function isRegisteredProviderId(id: string): boolean {
  return isKnownProviderId(id);
}

// info 获取所有已注册 provider id 列表
export function getAllProviderIds(): string[] {
  return getAppProviderIdsList();
}
