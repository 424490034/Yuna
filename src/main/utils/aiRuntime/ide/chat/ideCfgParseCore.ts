// info cfg:// URL 前缀
export const CFG_URL_PREFIX = 'cfg://';

// info 写选择器段（末段为 save 且段数 > 1 时识别）
export const CFG_SAVE_SEGMENT = 'save';

// info cfg 目标：段列表 + 是否 save 写
export interface CfgTarget {
  // info 设置项路径段（空 = 根）
  segments: string[];
  // info 末段 /save 已从 segments 移除
  save: boolean;
}

// info 解析 cfg:// URL（非 cfg 前缀返回 null）
export function parseCfgUrl(input: string): CfgTarget | null {
  const trimmed = input.trim();
  if (!trimmed.toLowerCase().startsWith(CFG_URL_PREFIX)) {
    return null;
  }
  // info 裁掉 query/fragment，[/.] 等价分隔并丢弃空段
  const segments = trimmed
    .slice(CFG_URL_PREFIX.length)
    .replace(/[?#][\s\S]*$/, '')
    .split(/[/.]/)
    .filter(Boolean);
  // info 仅当段数 > 1 且末段严格等于 save 时识别为写选择器
  const save = segments.length > 1 && segments[segments.length - 1] === CFG_SAVE_SEGMENT;
  if (save) {
    segments.pop();
  }
  return { segments, save };
}
