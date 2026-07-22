// info useChatKnowledgeBaseScope — 管理对话中选中的知识库 ID 状态
// info 提供：selectedBaseIds, setSelectedBaseIds, toggleBase, clearSelection, isSelected

import { useCallback, useState } from 'react';

// info 知识库选项接口（对外暴露，方便 Inputbar 等消费方使用）
export interface KnowledgeBaseOption {
  id: number;
  name: string;
}

// info useChatKnowledgeBaseScope 返回值
export interface UseChatKnowledgeBaseScopeResult {
  // info 当前选中的知识库 ID 列表
  selectedBaseIds: number[];
  // info 直接设置选中的知识库 ID 列表
  setSelectedBaseIds: (ids: number[]) => void;
  // info 切换单个知识库的选中状态（选中→取消选中，反之亦然）
  toggleBase: (baseId: number) => void;
  // info 清空所有选中的知识库
  clearSelection: () => void;
  // info 检查指定知识库是否已选中
  isSelected: (baseId: number) => boolean;
}

/**
 * useChatKnowledgeBaseScope — 管理对话中选中的知识库 ID 状态。
 *
 * 与 Inputbar 的知识库选择器配合使用，将选中的知识库 ID 列表
 * 通过 SendMessagePayload 传递到 AI 对话流程，最终到达后端
 * 的 KnowledgeSearchTool 等搜索工具，实现按知识库范围过滤。
 *
 * @returns {UseChatKnowledgeBaseScopeResult} 选中状态管理方法
 */
export function useChatKnowledgeBaseScope(): UseChatKnowledgeBaseScopeResult {
  // info 选中的知识库 ID 列表
  const [selectedBaseIds, setSelectedBaseIds] = useState<number[]>([]);

  // info 切换单个知识库的选中状态
  const toggleBase = useCallback((baseId: number) => {
    setSelectedBaseIds((prev) => {
      const index = prev.indexOf(baseId);
      if (index >= 0) {
        // info 已选中 → 取消选中
        return prev.filter((id) => id !== baseId);
      }
      // info 未选中 → 加入选中
      return [...prev, baseId];
    });
  }, []);

  // info 清空所有选中的知识库
  const clearSelection = useCallback(() => {
    setSelectedBaseIds([]);
  }, []);

  // info 检查指定知识库是否已选中
  const isSelected = useCallback(
    (baseId: number) => selectedBaseIds.includes(baseId),
    [selectedBaseIds],
  );

  return {
    selectedBaseIds,
    setSelectedBaseIds,
    toggleBase,
    clearSelection,
    isSelected,
  };
}