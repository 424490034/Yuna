// info Provider ID 类型和映射表
// info 将 extensionRegistry 中的所有 Provider name/alias/variant 映射到规范化 ID

// info App 层 Provider ID（字符串常量联合类型，由 buildAppProviderIds 构建）
export type AppProviderId = string;

// info 核心 + 应用扩展合并后的 Provider ID 映射表
// info 初始化时从 extensionRegistry 构建，支持 O(1) 查找
let _appProviderIds: Record<string, string> | null = null;
let _appProviderIdsList: string[] | null = null;

// info 构建 App Provider ID 映射表
// info 遍历 extensionRegistry 中所有 ProviderExtension，注册 name、aliases、variants
export function buildAppProviderIds(): Record<string, string> {
  // info 延迟导入避免循环依赖
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { extensionRegistry } = require('../../aiCore/core/providers/core/ExtensionRegistry');
  const extensions = extensionRegistry.getAll();
  const ids: Record<string, string> = {};

  for (const ext of extensions) {
    const { config } = ext;
    if (!config || !config.name) continue;
    const name = config.name as string;

    // info 注册自身：name → name
    ids[name] = name;

    // info 注册别名：alias → name
    const aliases = (config as { aliases?: readonly string[] }).aliases;
    if (aliases) {
      for (const alias of aliases) {
        ids[alias] = name;
      }
    }

    // info 注册变体：name-variantSuffix → name-variantSuffix
    const variants = (config as { variants?: ReadonlyArray<{ suffix: string }> }).variants;
    if (variants) {
      for (const variant of variants) {
        const variantId = `${name}-${variant.suffix}`;
        ids[variantId] = variantId;
      }
    }
  }

  _appProviderIds = ids;
  _appProviderIdsList = Object.values([...new Set(Object.values(ids))]);
  return ids;
}

// info 获取 App Provider ID 映射表（带缓存）
export function getAppProviderIds(): Record<string, string> {
  if (!_appProviderIds) {
    _appProviderIds = buildAppProviderIds();
  }
  return _appProviderIds;
}

// info 获取所有唯一的 App Provider ID 列表
export function getAppProviderIdsList(): string[] {
  if (!_appProviderIdsList) {
    getAppProviderIds();
  }
  return _appProviderIdsList!;
}

// info 按 ID 查找 App Provider ID（支持别名和变体）
export function resolveAppProviderId(id: string): string {
  const ids = getAppProviderIds();
  return ids[id] ?? 'openai-compatible';
}

// info 判断是否为已知 Provider ID
export function isKnownProviderId(id: string): boolean {
  const ids = getAppProviderIds();
  return id in ids;
}

// info 清除映射表缓存（测试或扩展动态注册后使用）
export function clearAppProviderIdsCache(): void {
  _appProviderIds = null;
  _appProviderIdsList = null;
}

// info AppProviderId 常量（基础 ID，不含变体）
// info 在 extensionRegistry 初始化后填充
export const appProviderIds = {
  get: resolveAppProviderId,
  has: isKnownProviderId,
  list: getAppProviderIdsList,
  all: getAppProviderIds,
  clear: clearAppProviderIdsCache,
} as const;
