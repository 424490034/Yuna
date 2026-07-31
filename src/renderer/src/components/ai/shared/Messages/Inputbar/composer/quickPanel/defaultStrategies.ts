// info QuickPanel 默认搜索策略 — 过滤和排序函数
// info 基于 Cherry Studio defaultStrategies.ts 迁移
// info 支持拼音搜索、模糊匹配和评分排序
import * as tinyPinyin from 'tiny-pinyin';
import type { QuickPanelFilterFn, QuickPanelListItem, QuickPanelSortFn } from './types';

// info 构建项的搜索文本串（拼接所有可搜索字段）
function buildItemHaystack(item: QuickPanelListItem): string {
  const parts: string[] = [];
  if (item.filterText) parts.push(item.filterText);
  if (typeof item.label === 'string') parts.push(item.label);
  if (typeof item.description === 'string') parts.push(item.description);
  if (item.searchAliases) parts.push(...item.searchAliases);
  return parts.join(' ');
}

// info 构建项的拼音表达
function buildItemPinyin(
  item: QuickPanelListItem,
  pinyinCache: WeakMap<QuickPanelListItem, string>,
): string {
  const cached = pinyinCache.get(item);
  if (cached !== undefined) return cached;

  const haystack = buildItemHaystack(item);
  const pinyin = tinyPinyin.convertToPinyin(haystack, '', true);
  pinyinCache.set(item, pinyin);
  return pinyin;
}

// info 默认过滤函数
// info 支持子串匹配和拼音模糊匹配
export const defaultFilterFn: QuickPanelFilterFn = (
  item,
  searchText,
  fuzzyRegex,
  pinyinCache,
) => {
  if (!searchText) return true;

  const filterText = buildItemHaystack(item);
  const lowerFilterText = filterText.toLowerCase();
  const lowerSearchText = searchText.toLowerCase();

  // info 直接子串匹配
  if (lowerFilterText.includes(lowerSearchText)) {
    return true;
  }

  // info 拼音匹配
  if (pinyinCache) {
    const itemPinyin = buildItemPinyin(item, pinyinCache);
    if (itemPinyin.toLowerCase().includes(lowerSearchText)) {
      return true;
    }
  }

  // info 模糊正则匹配
  return fuzzyRegex.test(filterText.toLowerCase());
};

// info 计算匹配评分（用于排序）
function calculateMatchScore(item: QuickPanelListItem, searchText: string): number {
  const filterText = buildItemHaystack(item);
  const lowerFilterText = filterText.toLowerCase();
  const lowerSearchText = searchText.toLowerCase();

  // info 完全匹配（最高优先级）
  if (lowerFilterText === lowerSearchText) {
    return 1000;
  }

  // info 标签完全匹配
  if (typeof item.label === 'string' && item.label.toLowerCase() === lowerSearchText) {
    return 900;
  }

  // info 以搜索文本开头
  if (lowerFilterText.startsWith(lowerSearchText)) {
    return 800;
  }

  // info 标签以搜索文本开头
  if (typeof item.label === 'string' && item.label.toLowerCase().startsWith(lowerSearchText)) {
    return 700;
  }

  // info 包含搜索文本（匹配位置越靠前得分越高）
  if (lowerFilterText.includes(lowerSearchText)) {
    const position = lowerFilterText.indexOf(lowerSearchText);
    return 600 - position;
  }

  // info 模糊匹配（低优先级）
  return 100;
}

// info 默认排序函数
// info 按匹配评分降序排列
export const defaultSortFn: QuickPanelSortFn = (items, searchText) => {
  if (!searchText) return items;

  return [...items].sort((a, b) => {
    const scoreA = calculateMatchScore(a, searchText);
    const scoreB = calculateMatchScore(b, searchText);
    return scoreB - scoreA;
  });
};