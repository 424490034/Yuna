import React, { useCallback, useMemo, useState } from 'react';
import { BookmarkManagerProps, SortableManagerNode } from './types';
import { useBookmarkFileActions } from './useBookmarkFileActions';
import { useBookmarkNodeActions } from './useBookmarkNodeActions';

/**
 * 书签管理业务状态
 */
export const useBookmarkManagerState = ({
  bookmarkBarId,
  draftParentId,
  bookmarkItems,
  getChildren,
  onDeleteNode,
  onOpenBookmark,
  onReorder,
  onImportBookmarks,
  onExportBookmarks,
  onAddCurrentTab,
  onClose,
}: BookmarkManagerProps) => {
  const [searchText, setSearchText] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState(draftParentId);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  /**
   * 当前文件夹节点
   */
  const folderNodes = useMemo(() => getChildren(selectedFolderId), [getChildren, selectedFolderId]);

  /**
   * 搜索结果
   */
  const filteredNodes = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();

    if (!keyword) {
      return folderNodes;
    }

    return bookmarkItems.filter((bookmark) => {
      return bookmark.title.toLowerCase().includes(keyword) || bookmark.url.toLowerCase().includes(keyword);
    });
  }, [bookmarkItems, folderNodes, searchText]);

  /**
   * 排序数据
   */
  const sortableNodes = useMemo(() => filteredNodes as SortableManagerNode[], [filteredNodes]);

  /**
   * 是否搜索中
   */
  const isSearching = useMemo(() => Boolean(searchText.trim()), [searchText]);

  /**
   * 处理搜索
   */
  const handleSearchChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchText(event.target.value);
  }, []);

  /**
   * 切换编辑菜单
   */
  const handleToggleMenu = useCallback(() => {
    setMenuOpen((value) => !value);
  }, []);

  /**
   * 文件导入导出动作
   */
  const { handleImportFileChange, handleExportBookmarks } = useBookmarkFileActions({
    bookmarkBarId,
    setImporting,
    setExporting,
    setMenuOpen,
    setSelectedFolderId,
    onImportBookmarks,
    onExportBookmarks,
  });

  /**
   * 节点操作动作
   */
  const {
    handleSetList,
    handleOpenNode,
    handleDeleteNode,
    handleAddCurrentTab,
  } = useBookmarkNodeActions({
    searchText,
    selectedFolderId,
    setSelectedFolderId,
    onDeleteNode,
    onOpenBookmark,
    onReorder,
    onAddCurrentTab,
    onClose,
  });

  return {
    searchText,
    filteredNodes,
    sortableNodes,
    isSearching,
    importing,
    exporting,
    menuOpen,
    handleSearchChange,
    handleToggleMenu,
    handleImportFileChange,
    handleExportBookmarks,
    handleSetList,
    handleOpenNode,
    handleDeleteNode,
    handleAddCurrentTab,
  };
};
