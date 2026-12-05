/**
 * Provider 预设映射层（开放字符串，不建封闭枚举）：
 * 把 UI/历史别名归一到规范 provider id，供身份键、目录与价格缓存复用。
 * 未知 provider 原样返回，新增 provider 只登记数据、不改类型。
 */

/** Provider 预设条目（规范 id + 兼容别名） */
export interface ProviderPresetEntry {
  /** 规范 provider id */
  id: string;
  /** 兼容别名（小写，与规范化 token 同形） */
  aliases?: readonly string[];
}

/** 已知 provider 预设表（数据驱动，非类型约束） */
export const PROVIDER_PRESET_ENTRIES: readonly ProviderPresetEntry[] = [
  { id: 'openai', aliases: ['open-ai'] },
  { id: 'anthropic', aliases: ['claude'] },
  {
    id: 'google',
    aliases: ['gemini', 'google-gemini', 'google-interactions', 'google-gemini-cli'],
  },
  { id: 'deepseek' },
  { id: 'zai', aliases: ['z.ai', 'z-ai'] },
  { id: 'zhipu', aliases: ['bigmodel', 'glm'] },
  { id: 'moonshot', aliases: ['moonshot-ai'] },
  { id: 'moonshot-global' },
  { id: 'kimi-code', aliases: ['kimi-code-global', 'moonshot-kimi-code'] },
  { id: 'minimax-portal', aliases: ['minimax'] },
  { id: 'minimax-portal-cn', aliases: ['minimax-cn'] },
  { id: 'qwen-portal', aliases: ['qwen', 'dashscope'] },
  { id: 'openrouter' },
  { id: 'siliconflow', aliases: ['silicon'] },
  { id: 'ark', aliases: ['volcengine-ark', 'volces'] },
  { id: 'ollama', aliases: ['ollama-local'] },
  { id: 'refuseless' },
  { id: 'arkanecloud' },
  { id: 'verda' },
  { id: 'devin', aliases: ['devin-agent'] },
  { id: 'custom' },
];

/** 规范化 provider token（小写、空白转连字符） */
export function normalizeProviderTypeToken(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().toLowerCase().replace(/\s+/g, '-');
}

/** 别名索引（模块加载时构建一次） */
const presetByToken = new Map<string, ProviderPresetEntry>();
for (const entry of PROVIDER_PRESET_ENTRIES) {
  presetByToken.set(entry.id, entry);
  for (const alias of entry.aliases ?? []) {
    presetByToken.set(alias, entry);
  }
}

/**
 * 按 id 或别名查预设
 *
 * @param raw provider 标识
 * @returns 命中的预设条目或 undefined
 */
export function resolveProviderPreset(raw: unknown): ProviderPresetEntry | undefined {
  const token = normalizeProviderTypeToken(raw);
  if (!token) {
    return undefined;
  }
  return presetByToken.get(token);
}

/**
 * 归一 provider id：命中预设返回规范 id，未知值保留规范化 token
 *
 * @param raw provider 标识
 * @returns 规范 provider id（空输入返回空串）
 */
export function canonicalProviderType(raw: unknown): string {
  const token = normalizeProviderTypeToken(raw);
  return resolveProviderPreset(token)?.id ?? token;
}
