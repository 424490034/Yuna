// info 搜索别名工具 — 构建 QuickPanel 搜索别名列表
// info 参考 getQuickPanelSearchAliases 设计
// info 用于在 QuickPanel 面板中提供额外的搜索关键词

// info 构建搜索别名（合并英文文本和额外别名）
export function getQuickPanelSearchAliases(
  englishText: string,
  extraAliases: readonly string[] = [],
): string[] {
  const aliases = new Set<string>();

  for (const value of [englishText, ...extraAliases]) {
    if (typeof value !== 'string') continue;
    const alias = value.trim();
    if (!alias) continue;
    aliases.add(alias);
  }

  return Array.from(aliases);
}