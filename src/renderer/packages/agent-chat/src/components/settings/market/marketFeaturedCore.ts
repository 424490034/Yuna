/**
 * marketFeaturedCore — 精选大卡索引解析（纯函数）
 *
 * 内置静态 JSON 的宽松校验：字段缺失或类型错误的条目直接丢弃，保证市场页不被脏数据拖垮。
 */

/** 精选可归属的 tab */
export type FeaturedTabId = 'skills' | 'mcp' | 'plugins';

/** 单条精选 */
export interface FeaturedEntry {
  /** 稳定 id */
  id: string;
  /** 名称 */
  name: string;
  /** 描述 */
  description: string;
  /** 徽标 */
  badges: string[];
  /** 详情链接 */
  url: string;
}

/** 精选索引 */
export interface FeaturedIndex {
  /** 技能精选 */
  skills: FeaturedEntry[];
  /** MCP 精选 */
  mcp: FeaturedEntry[];
  /** 插件精选 */
  plugins: FeaturedEntry[];
}

/** 读取非空字符串 */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取字符串数组 */
function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
}

/** 解析单条精选；非法返回 null */
function parseEntry(raw: unknown): FeaturedEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const id = readStr(record.id);
  const name = readStr(record.name);
  const url = readStr(record.url);
  if (!id || !name || !url) {
    return null;
  }
  return {
    id,
    name,
    description: readStr(record.description),
    badges: readStringArray(record.badges),
    url,
  };
}

/** 解析索引；非法条目丢弃 */
export function parseFeaturedIndex(raw: unknown): FeaturedIndex {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const parseList = (value: unknown): FeaturedEntry[] =>
    Array.isArray(value)
      ? value
          .map((item) => parseEntry(item))
          .filter((item): item is FeaturedEntry => item !== null)
      : [];
  return {
    skills: parseList(record.skills),
    mcp: parseList(record.mcp),
    plugins: parseList(record.plugins),
  };
}

/** 取指定 tab 的精选列表 */
export function pickFeatured(
  index: FeaturedIndex,
  tab: FeaturedTabId,
): FeaturedEntry[] {
  return index[tab];
}
