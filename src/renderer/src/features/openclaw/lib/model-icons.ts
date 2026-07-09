/**
 * 模型图标映射 — 将 provider type 映射到 @lobehub/icons 下载的 SVG 图标
 *
 * 图标来源：@lobehub/icons (https://lobehub.com/icons)
 * 存放位置：public/img/icon/models/
 */

/* 图标基础路径（相对路径，配合 vite base: './' 在打包后正确解析） */
export const MODEL_ICON_BASE = 'img/icon/models';

/* provider type → 图标文件名映射 */
const PROVIDER_ICON_MAP: Record<string, string> = {
  zai: 'zhipu.svg',
  'minimax-portal-cn': 'minimax.svg',
  'minimax-portal': 'minimax.svg',
  moonshot: 'moonshot.svg',
  deepseek: 'deepseek.svg',
  siliconflow: 'siliconcloud.svg',
  ark: 'bytedance.svg',
  anthropic: 'anthropic.svg',
  openai: 'openai.svg',
  google: 'google.svg',
  openrouter: 'openrouter.svg',
  'qwen-portal': 'qwen.svg',
  ollama: 'ollama.svg',
  custom: 'custom.svg',
};

/**
 * 根据 provider type 获取模型图标完整路径
 * @param providerType - 提供商类型标识（如 'openai', 'deepseek'）
 * @returns 图标路径供 <img src> 使用，未匹配时返回 custom 默认图标
 */
export function getModelIconPath(providerType: string | undefined): string {
  if (!providerType) {
    return `${MODEL_ICON_BASE}/custom.svg`;
  }

  /* 精确匹配 */
  const directMatch = PROVIDER_ICON_MAP[providerType];
  if (directMatch) {
    return `${MODEL_ICON_BASE}/${directMatch}`;
  }

  /* 小写匹配 */
  const lowerType = providerType.toLowerCase();
  const lowerMatch = PROVIDER_ICON_MAP[lowerType];
  if (lowerMatch) {
    return `${MODEL_ICON_BASE}/${lowerMatch}`;
  }

  /* 模糊匹配：尝试在映射 key 中查找包含关系 */
  for (const [key, filename] of Object.entries(PROVIDER_ICON_MAP)) {
    if (lowerType.includes(key) || key.includes(lowerType)) {
      return `${MODEL_ICON_BASE}/${filename}`;
    }
  }

  /* 兜底：使用默认图标 */
  return `${MODEL_ICON_BASE}/custom.svg`;
}

/**
 * 根据 provider type 获取纯图标文件名
 * @param providerType - 提供商类型标识
 * @returns 图标文件名，未匹配时返回 'custom.svg'
 */
export function getModelIconFileName(providerType: string | undefined): string {
  if (!providerType) return 'custom.svg';

  const directMatch = PROVIDER_ICON_MAP[providerType];
  if (directMatch) return directMatch;

  const lowerType = providerType.toLowerCase();
  const lowerMatch = PROVIDER_ICON_MAP[lowerType];
  if (lowerMatch) return lowerMatch;

  for (const [key, filename] of Object.entries(PROVIDER_ICON_MAP)) {
    if (lowerType.includes(key) || key.includes(lowerType)) {
      return filename;
    }
  }

  return 'custom.svg';
}
