// searchPlugins — 插件市场与已装插件的关键词检索（只读模型工具）
// info 供模型在任务需要外部能力时发现可用插件；不含安装/启停/卸载等管理动作
import * as z from 'zod';
import {
  listMarketplaces,
  scanInstalledPlugins,
  type InstalledPluginRecord,
  type MarketplacePluginViewWithInstalls,
} from '../../../aiRuntime/ide/plugins/PluginManagerService';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 检索结果条目（installed 标注是否已装，供模型区分「可推荐安装」与「已可用」）
interface SearchPluginHit {
  /** 插件名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 版本 */
  version: string | null;
  /** 分类 */
  category: string | null;
  /** 标签 */
  tags: string[];
  /** 来源市场名（本地安装为 null） */
  marketplace: string | null;
  /** 是否已安装 */
  installed: boolean;
  /** 启用状态（未安装恒为 null） */
  enabled: boolean | null;
  /** 安装域（未安装恒为 null） */
  scope: 'user' | 'project' | null;
}

// info 检索响应体
interface SearchPluginsResult {
  /** 本次检索关键词 */
  query: string;
  /** 命中总数（截断前） */
  total: number;
  /** 返回条目（受 limit 截断） */
  results: SearchPluginHit[];
  /** 是否发生截断 */
  truncated: boolean;
  /** 降级提示（市场清单读失败时非空） */
  warnings: string[];
}

// info 参数 Schema
const parameters = z.object({
  query: z.string().min(1).describe('检索关键词：优先品牌/产品名（如 Postman、Figma），无名产品时给 2-4 个能力词（如 "database table schema"）'),
  limit: z.number().min(1).max(50).optional().describe('最多返回条数，默认 20'),
});

// info 默认返回条数
const DEFAULT_LIMIT = 20;

/** 关键词小写化 */
function lower(value: string): string {
  return value.toLowerCase();
}

/**
 * 判断插件条目是否命中关键词（名称/描述/标签/分类任一子串匹配，大小写不敏感）。
 * @param entry 插件条目
 * @param needle 小写关键词
 * @returns 是否命中
 */
function matches(entry: { name: string; description: string | null; tags: string[]; category: string | null }, needle: string): boolean {
  if (lower(entry.name).includes(needle)) return true;
  if (entry.description && lower(entry.description).includes(needle)) return true;
  if (entry.category && lower(entry.category).includes(needle)) return true;
  return entry.tags.some((tag) => lower(tag).includes(needle));
}

/**
 * 市场插件视图 → 检索条目（installed=false）。
 * @param view 市场插件视图
 * @param marketName 市场名
 * @returns 检索条目
 */
function fromMarketView(view: MarketplacePluginViewWithInstalls, marketName: string): SearchPluginHit {
  return {
    name: view.name,
    description: view.description,
    version: view.version,
    category: view.category,
    tags: view.tags,
    marketplace: marketName,
    installed: false,
    enabled: null,
    scope: null,
  };
}

/**
 * 已装插件记录 → 检索条目。
 * @param record 已装插件记录
 * @returns 检索条目
 */
function fromInstalledRecord(record: InstalledPluginRecord): SearchPluginHit {
  return {
    name: record.pluginName,
    description: record.description,
    version: record.version,
    category: null,
    tags: [],
    marketplace: record.marketplaceName,
    installed: true,
    enabled: record.enabled,
    scope: record.scope,
  };
}

// info 检索入参类型
type SearchPluginsParams = {
  query: string;
  limit?: number;
};

// info 插件检索工具（只读：仅检索与标注，不做任何安装/启停动作）
export const searchPlugins: AnyAgentTool<SearchPluginsParams> = {
  name: 'searchPlugins',
  description:
    'Search installed plugin marketplaces and locally installed plugins by keyword. ' +
    'Returns name/description/tags plus an `installed` flag so you can tell usable ' +
    'plugins from install candidates. Read-only: it never installs or configures anything.',
  parameters,
  readOnly: true,
  category: 'automation',
  execute: async (params: SearchPluginsParams): Promise<string> => {
    const { query, limit } = params;
    const cap = Math.min(limit ?? DEFAULT_LIMIT, DEFAULT_LIMIT * 5);
    const needle = lower(query.trim());
    const warnings: string[] = [];
    const hits: SearchPluginHit[] = [];

    // info 市场清单检索：读失败降级继续（已装插件不受影响）
    try {
      const views = await listMarketplaces();
      for (const view of views) {
        if (view.error) continue;
        for (const plugin of view.plugins) {
          if (matches(plugin, needle)) {
            hits.push(fromMarketView(plugin, view.name));
          }
        }
      }
    } catch {
      warnings.push('部分市场清单读取失败，仅返回已安装插件');
    }

    // info 已装插件检索：去重（同名市场条目让位于安装记录，安装事实优先）
    try {
      const installed = await scanInstalledPlugins();
      const hitNames = new Set(hits.map((hit) => lower(hit.name)));
      for (const record of installed) {
        const isDuplicate = hitNames.has(lower(record.pluginName));
        if (!isDuplicate && matches(
          { name: record.pluginName, description: record.description, tags: [], category: null },
          needle,
        )) {
          hits.push(fromInstalledRecord(record));
        } else if (isDuplicate) {
          // info 用安装事实覆盖市场视图中的同名条目
          const idx = hits.findIndex((hit) => lower(hit.name) === lower(record.pluginName));
          if (idx >= 0) hits[idx] = fromInstalledRecord(record);
        }
      }
    } catch {
      warnings.push('已安装插件扫描失败，仅返回市场条目');
    }

    const total = hits.length;
    return JSON.stringify({
      query,
      total,
      results: hits.slice(0, cap),
      truncated: total > cap,
      warnings,
    } satisfies SearchPluginsResult);
  },
};
