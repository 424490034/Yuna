/** 多实例 provider 类型集合 */
const MULTI_INSTANCE_PROVIDER_TYPES = new Set(['custom', 'ollama']);

/** MiniMax provider 的 openclaw.json key */
export const OPENCLAW_PROVIDER_KEY_MINIMAX = 'minimax-portal';

/** Moonshot provider 的 openclaw.json key */
export const OPENCLAW_PROVIDER_KEY_MOONSHOT = 'moonshot';

/** Moonshot 全球版 provider 的 openclaw.json key */
export const OPENCLAW_PROVIDER_KEY_MOONSHOT_GLOBAL = 'moonshot-global';

/** OpenClaw 内置 Z.AI runtime provider id（CN 与 Global 共用此 key，参见 docs.openclaw.ai/providers/zai） */
export const OPENCLAW_PROVIDER_KEY_ZAI = 'zai';

/** 支持 OAuth 的 provider 类型列表（qwen-portal 已废弃，移除） */
const OAUTH_PROVIDER_TYPES = [
  'minimax-portal',
  'minimax-portal-cn',
] as const;

/** OAuth 插件 provider key 列表（qwen-portal 已废弃，移除） */
const OPENCLAW_OAUTH_PLUGIN_PROVIDER_KEYS = [
  OPENCLAW_PROVIDER_KEY_MINIMAX,
] as const;

/** OAuth provider 类型 Set，用于快速查找 */
const OAUTH_PROVIDER_TYPE_SET = new Set<string>(OAUTH_PROVIDER_TYPES);

/** OAuth 插件 provider key Set，用于快速查找 */
const OPENCLAW_OAUTH_PLUGIN_PROVIDER_KEY_SET = new Set<string>(
  OPENCLAW_OAUTH_PLUGIN_PROVIDER_KEYS,
);

/** provider key 别名映射，用于将区域变体映射到统一 key */
const PROVIDER_KEY_ALIASES: Record<string, string> = {
  'minimax-portal-cn': OPENCLAW_PROVIDER_KEY_MINIMAX,
  // OpenClaw Z.AI provider key is always `zai` (Global UI vendor aliases here).
  'zai-global': OPENCLAW_PROVIDER_KEY_ZAI,
};

/**
 * 根据 provider type 和 providerId 获取 openclaw.json 中的 key
 * 对于多实例类型（custom/ollama），会生成 type-suffix 格式的 key
 * 如果 providerId 已经是 runtime key 格式（如 "custom-XXXXXXXX"），直接返回以避免 double-hashing
 */
export function getOpenClawProviderKeyForType(
  type: string,
  providerId: string,
): string {
  if (MULTI_INSTANCE_PROVIDER_TYPES.has(type)) {
    // 如果 providerId 已经是 runtime key（例如从 openclaw.json 重新加载的 "custom-XXXXXXXX"），
    // 直接返回以避免 double-hashing
    const prefix = `${type}-`;
    if (providerId.startsWith(prefix)) {
      const tail = providerId.slice(prefix.length);
      if (tail.length === 8 && !tail.includes('-')) {
        return providerId;
      }
    }
    const suffix = providerId.replace(/-/g, '').slice(0, 8);
    return `${type}-${suffix}`;
  }

  return PROVIDER_KEY_ALIASES[type] ?? type;
}

/**
 * 获取映射到指定 openclaw.json key 的所有 vendorId 值
 * 例如 getAliasSourceTypes('minimax-portal') → ['minimax-portal-cn']
 */
export function getAliasSourceTypes(openClawKey: string): string[] {
  return Object.entries(PROVIDER_KEY_ALIASES)
    .filter(([, target]) => target === openClawKey)
    .map(([source]) => source);
}

/** 判断是否为 OAuth provider 类型 */
export function isOAuthProviderType(type: string): boolean {
  return OAUTH_PROVIDER_TYPE_SET.has(type);
}

/** 判断是否为 Z.AI provider 类型（含区域别名 zai-global） */
export function isZaiProviderType(type: string): boolean {
  return type === OPENCLAW_PROVIDER_KEY_ZAI || type === 'zai-global';
}

/** 判断是否为 OpenClaw OAuth 插件 provider key */
export function isOpenClawOAuthPluginProviderKey(provider: string): boolean {
  return OPENCLAW_OAUTH_PLUGIN_PROVIDER_KEY_SET.has(provider);
}
