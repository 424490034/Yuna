import { Dispatch, SetStateAction, useCallback } from 'react';
import { BookmarkManagerProps, SortableManagerNode } from './types';

/**
 * 节点动作参数
 */
interface UseBookmarkNodeActionsParams {
  /** 搜索文本 */
  searchText: string;

  /** 当前文件夹 ID */
  selectedFolderId: string;

  /** 设置选中文件夹 */
  setSelectedFolderId: Dispatch<SetStateAction<string>>;

  /** 删除节点 */
  onDeleteNode: BookmarkManagerProps['onDeleteNode'];

  /** 打开书签 */
  onOpenBookmark: BookmarkManagerProps['onOpenBookmark'];

  /** 重排节点 */
  onReorder: BookmarkManagerProps['onReorder'];

  /** 添加当前标签页 */
  onAddCurrentTab: BookmarkManagerProps['onAddCurrentTab'];

  /** 关闭管理面板 */
  onClose: BookmarkManagerProps['onClose'];
}

/**
 * 书签节点动作
 */
export const useBookmarkNodeActions = ({
  searchText,
  selectedFolderId,
  setSelectedFolderId,
  onDeleteNode,
  onOpenBookmark,
  onReorder,
  onAddCurrentTab,
  onClose,
}: UseBookmarkNodeActionsParams) => {
  /**
   * 处理排序
   */
  const handleSetList = useCallback(
    (nextNodes: SortableManagerNode[]) => {
      if (searchText.trim()) {
        return;
      }

      void onReorder(selectedFolderId, nextNodes.map((node) => node.id));
    },
    [onReorder, searchText, selectedFolderId],
  );

  /**
   * 打开节点
   */
  const handleOpenNode = useCallback(
    (node: SortableManagerNode) => {
      if (node.type === 'bookmark') {
        onOpenBookmark(node, 'current');
        onClose();
        return;
      }

      setSelectedFolderId(node.id);
    },
    [onClose, onOpenBookmark, setSelectedFolderId],
  );

  /**
   * 删除节点
   */
  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      void onDeleteNode(nodeId);
    },
    [onDeleteNode],
  );

  /**
   * 添加当前标签页
   */
  const handleAddCurrentTab = useCallback(() => {
    onAddCurrentTab();
  }, [onAddCurrentTab]);

  return {
    handleSetList,
    handleOpenNode,
    handleDeleteNode,
    handleAddCurrentTab,
  };
};
