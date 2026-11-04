import React, { memo, useCallback } from 'react';
import { ReactSortable } from 'react-sortablejs';
import { BookmarkNode } from '../../types';
import { BookmarkDrawerFooter } from './components/BookmarkDrawerFooter';
import { BookmarkDrawerHeader } from './components/BookmarkDrawerHeader';
import { BookmarkDrawerItem } from './components/BookmarkDrawerItem';
import {
  ListArea,
  ListShell,
  Overlay,
  Panel,
  SortableWrap,
  StateBox,
  StateTitle,
} from './components/BookmarkDrawerLayout';
import { BookmarkDrawerSearch } from './components/BookmarkDrawerSearch';
import { BookmarkDrawerToolbar } from './components/BookmarkDrawerToolbar';
import { BookmarkManagerProps } from './components/types';
import { useBookmarkManagerState } from './components/useBookmarkManagerState';

/**
 * 书签管理组件
 */
export const BookmarkManager = memo<BookmarkManagerProps>((props) => {
  const {
    open,
    getChildren,
    onClose,
  } = props;
  const {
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
  } = useBookmarkManagerState(props);

  /**
   * 渲染节点
   */
  const renderNode = useCallback(
    (node: BookmarkNode) => {
      return (
        <BookmarkDrawerItem
          key={node.id}
          node={node}
          childCount={node.type === 'folder' ? getChildren(node.id).length : 0}
          onOpenNode={handleOpenNode}
          onDeleteNode={handleDeleteNode}
        />
      );
    },
    [getChildren, handleDeleteNode, handleOpenNode],
  );

  if (!open) {
    return null;
  }

  return (
    <Overlay onClick={onClose}>
      <Panel aria-label="书签管理侧栏" onClick={(event) => event.stopPropagation()}>
        <BookmarkDrawerHeader onClose={onClose} />
        <BookmarkDrawerSearch value={searchText} onChange={handleSearchChange} />
        <ListShell>
          <BookmarkDrawerToolbar
            menuOpen={menuOpen}
            importing={importing}
            exporting={exporting}
            onToggleMenu={handleToggleMenu}
            onImportFileChange={handleImportFileChange}
            onExportBookmarks={handleExportBookmarks}
          />
          <ListArea>
            {filteredNodes.length > 0 ? (
              isSearching ? (
                <SortableWrap>{filteredNodes.map(renderNode)}</SortableWrap>
              ) : (
                <ReactSortable tag={SortableWrap} list={sortableNodes} setList={handleSetList} forceFallback>
                  {filteredNodes.map(renderNode)}
                </ReactSortable>
              )
            ) : (
              <StateBox>
                <StateTitle>{isSearching ? '未找到匹配的书签' : '暂无书签'}</StateTitle>
                {!isSearching ? '点击添加当前标签页创建第一个书签' : null}
              </StateBox>
            )}
          </ListArea>
        </ListShell>
        <BookmarkDrawerFooter onAddCurrentTab={handleAddCurrentTab} />
      </Panel>
    </Overlay>
  );
});

BookmarkManager.displayName = 'BookmarkManager';
