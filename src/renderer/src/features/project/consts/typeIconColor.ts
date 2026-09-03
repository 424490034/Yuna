// info 项目集成员项目类型徽标色板（固定色不随主题切换，对齐 UI 图彩色头像）

// info 8 色柔和色板
export const TypeIconPalette = [
  '#5B8DEF',
  '#F2994A',
  '#27AE60',
  '#9B51E0',
  '#EB5757',
  '#2D9CDB',
  '#F2C94C',
  '#56CCF2',
] as const;

// info 按类型名稳定取色（未知类型哈希兜底，保证同类型同色）
export function typeIconColor(type: string): string {
  // info 简单稳定哈希
  let hash = 0;
  for (let i = 0; i < type.length; i += 1) {
    hash = (hash * 31 + type.charCodeAt(i)) >>> 0;
  }
  return TypeIconPalette[hash % TypeIconPalette.length];
}
