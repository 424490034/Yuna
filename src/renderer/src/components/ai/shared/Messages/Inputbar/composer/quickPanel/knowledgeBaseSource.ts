// info 知识库 suggestion 源 — 通过 # 触发，选择知识库
// info 基于 Cherry Studio 知识库面板设计迁移
// info 支持查询知识库列表，选择后插入 knowledge 类型 token（携带 knowledgeBaseId 和 promptText）
import type { QuickPanelItem } from '../quickPanel/QuickPanel';
import { knowledgeBaseToComposerToken, type KnowledgeBaseInfo } from './composerTokens';

// info 运行时知识库列表缓存
let cachedKnowledgeBases: QuickPanelItem[] = [];

// info 设置知识库列表（由 Inputbar 在初始化时调用）
export function setKnowledgeItems(items: QuickPanelItem[]): void {
  cachedKnowledgeBases = items;
}

// info 根据知识库选项列表构建面板项（使用 knowledgeBaseToComposerToken 生成含 promptText 的 token）
export function buildKnowledgeItemsFromOptions(
  options: KnowledgeBaseInfo[],
): QuickPanelItem[] {
  const items = options.map((kb) => {
    const token = knowledgeBaseToComposerToken(kb);
    return {
      id: token.id,
      kind: 'knowledge' as const,
      label: token.label,
      promptText: token.promptText,
      payload: token.payload,
    };
  });
  setKnowledgeItems(items);
  return items;
}

// info 根据查询过滤知识库列表
export function getKnowledgeItems(query: string): QuickPanelItem[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedKnowledgeBases.slice(0, 20);
  return cachedKnowledgeBases
    .filter(
      (item) =>
        item.label.toLowerCase().includes(lowerQuery) ||
        (item.description && item.description.toLowerCase().includes(lowerQuery)),
    )
    .slice(0, 20);
}