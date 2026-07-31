// info 模型建议项 — 通过 @ 触发
// info 注意：模型列表由外部注入，运行时通过 setModelItems 更新
import type { QuickPanelItem } from './QuickPanel';

// info 运行时模型列表缓存
let cachedModels: QuickPanelItem[] = [];

// info 设置模型列表（由 Inputbar 在初始化时调用）
export function setModelItems(models: QuickPanelItem[]): void {
  cachedModels = models;
}

// info 根据查询过滤模型列表
export function getModelItems(query: string): QuickPanelItem[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedModels.slice(0, 20);
  return cachedModels.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery)),
  ).slice(0, 20);
}