// info OMP 新 Provider 注册表：定义查找 / 别名归一 / 端点与环境变量解析

import { OMP_PROVIDER_DEFINITIONS } from './definitions';
import type { OmpProviderDefinition } from './types';

// info 环境变量快照（缺省读取 process.env）
export type OmpEnv = Readonly<Record<string, string | undefined>>;

// info 注册表：id 与小写别名统一索引
const definitionsById = new Map<string, OmpProviderDefinition>();

// info 构建索引（模块加载时执行一次，别名冲突先注册者优先）
for (const definition of OMP_PROVIDER_DEFINITIONS) {
  definitionsById.set(definition.id.toLowerCase(), definition);
  for (const alias of definition.aliases ?? []) {
    const key = alias.toLowerCase();
    if (!definitionsById.has(key)) {
      definitionsById.set(key, definition);
    }
  }
}

// info 列出全部新 Provider 定义
export function listOmpProviderDefinitions(): readonly OmpProviderDefinition[] {
  return OMP_PROVIDER_DEFINITIONS;
}

// info 按 id 或别名查询定义（未知返回 undefined）
export function getOmpProviderDefinition(
  id: string,
): OmpProviderDefinition | undefined {
  const key = id.trim().toLowerCase();
  return key ? definitionsById.get(key) : undefined;
}

// info 将 id/别名归一为规范 Provider id（未知返回 undefined）
export function resolveOmpProviderId(id: string): string | undefined {
  return getOmpProviderDefinition(id)?.id;
}

// info 读取环境变量字符串（去空白，空值视为未设置）
function readEnvValue(env: OmpEnv, key: string | undefined): string | undefined {
  if (!key) {
    return undefined;
  }
  const value = env[key];
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : undefined;
}

// info 去掉尾部斜杠
function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

// info 追加路径段（已存在则原样返回）
function appendPath(url: string, segment: string | undefined): string {
  const base = withoutTrailingSlash(url);
  if (!segment) {
    return base;
  }
  const suffix = segment.startsWith('/') ? segment : `/${segment}`;
  return base.endsWith(suffix) ? base : `${base}${suffix}`;
}

// info 校验 AWS 区域格式（防环境变量注入非法主机名）
const REGION_PATTERN = /^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/;

// info 解析 Provider 有效端点：环境变量覆盖 → 区域模板 → 默认端点
export function resolveOmpProviderBaseUrl(
  definition: OmpProviderDefinition,
  env: OmpEnv = process.env,
): string | undefined {
  const envBaseUrl = readEnvValue(env, definition.baseUrlEnv);
  if (envBaseUrl) {
    return appendPath(envBaseUrl, definition.baseUrlEnvAppend);
  }
  const region = readEnvValue(env, definition.baseUrlRegionEnv);
  if (region && definition.baseUrlRegionTemplate && REGION_PATTERN.test(region)) {
    return withoutTrailingSlash(
      definition.baseUrlRegionTemplate.replace('{region}', region),
    );
  }
  return definition.defaultBaseUrl ? withoutTrailingSlash(definition.defaultBaseUrl) : undefined;
}

// info 按 vendorId 解析有效端点（未知 Provider 返回 undefined）
export function resolveOmpProviderBaseUrlForVendor(
  vendorId: string,
  env: OmpEnv = process.env,
): string | undefined {
  const definition = getOmpProviderDefinition(vendorId);
  return definition ? resolveOmpProviderBaseUrl(definition, env) : undefined;
}

// info 命中的环境变量 API Key
export interface OmpEnvApiKey {
  // info 环境变量名
  envKey: string;
  // info 环境变量值
  apiKey: string;
}

// info 按候选顺序读取首个非空环境变量 API Key（无则 undefined）
export function findOmpProviderEnvApiKey(
  definition: OmpProviderDefinition,
  env: OmpEnv = process.env,
): OmpEnvApiKey | undefined {
  for (const envKey of definition.envKeys) {
    const apiKey = readEnvValue(env, envKey);
    if (apiKey) {
      return { envKey, apiKey };
    }
  }
  return undefined;
}
