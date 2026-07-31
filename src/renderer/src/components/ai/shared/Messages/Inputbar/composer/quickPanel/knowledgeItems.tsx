// info 知识库建议项 — 通过 # 触发
// info 知识库列表由外部注入，运行时通过 setKnowledgeItems 更新
import type { QuickPanelItem } from './QuickPanel';

// info 运行时知识库列表缓存
let cachedKnowledgeBases: QuickPanelItem[] = [];

// info 设置知识库列表（由 Inputbar 在初始化时调用）
export function setKnowledgeItems(items: QuickPanelItem[]): void {
  cachedKnowledgeBases = items;
}

// info 根据查询过滤知识库列表
export function getKnowledgeItems(query: string): QuickPanelItem[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedKnowledgeBases.slice(0, 20);
  return cachedKnowledgeBases.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery)),
  ).slice(0, 20);
}