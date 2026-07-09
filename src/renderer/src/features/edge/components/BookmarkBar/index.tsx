import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { DownOutlined, FolderFilled } from '@ant-design/icons';
import { ReactSortable } from 'react-sortablejs';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { BOOKMARK_BAR_CONFIG } from '../../consts/tabConfig';
import {
  BookmarkFolderNode,
  BookmarkLinkNode,
  BookmarkNode,
  BookmarkOpenDisposition,
} from '../../types';
import { Popover } from 'antd';
import { BookmarkFavicon } from '../BookmarkFavicon';

/**
 * 书签栏组件属性
 */
interface BookmarkBarProps {
  /** 书签列表 */
  items: BookmarkNode[];

  /** 打开书签 */
  onOpenBookmark: (
    bookmark: BookmarkLinkNode,
    disposition: BookmarkOpenDisposition,
  ) => void;

  /** 删除书签节点 */
  onDeleteNode: (nodeId: string) => void;

  /** 打开书签管理 */
  onOpenManager: () => void;

  /** 重排书签栏 */
  onReorder: (orderedIds: string[]) => void;

  /** 获取子节点 */
  getChildren: (parentId: string) => BookmarkNode[];

  /** 外部关闭信号 */
  closeSignal: number;

  /** 菜单打开状态变更 */
  onMenuOpenChange: (open: boolean) => void;
}

/**
 * 菜单状态
 */
interface ContextMenuState {
  /** 坐标 X */
  x: number;

  /** 坐标 Y */
  y: number;

  /** 当前节点 */
  node: BookmarkNode | null;
}

/**
 * 文件夹菜单状态
 */
interface FolderMenuState {
  /** 坐标 X */
  x: number;

  /** 坐标 Y */
  y: number;

  /** 文件夹节点 */
  folder: BookmarkFolderNode;
}

/**
 * 溢出菜单状态
 */
interface OverflowMenuState {
  /** 坐标 X */
  x: number;

  /** 坐标 Y */
  y: number;
}

/**
 * 排序项目
 */
type SortableBookmarkItem = BookmarkNode;

/**
 * Edge菜单背景色
 */
const EDGE_MENU_BACKGROUND = '#1f232c';

/**
 * 书签栏容器
 */
const BookmarkBarWrapper = styled.div`
  display: flex;
  align-items: center;
  height: ${BOOKMARK_BAR_CONFIG.HEIGHT}px;
  padding: ${BOOKMARK_BAR_CONFIG.PADDING};
  background-color: ${Color.EdgeToolbarBackground};
  gap: ${BOOKMARK_BAR_CONFIG.ITEM_GAP}px;
  overflow: hidden;
  position: relative;
`;

/**
 * 排序容器
 */
const VisibleArea = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
`;

/**
 * 排序容器
 */
const SortableList = styled.div`
  display: flex;
  align-items: center;
  gap: ${BOOKMARK_BAR_CONFIG.ITEM_GAP}px;
  min-height: 100%;
  overflow: hidden;
`;

/**
 * 测量容器
 */
const MeasureList = styled.div`
  position: absolute;
  left: -10000px;
  top: -10000px;
  display: flex;
  align-items: center;
  gap: ${BOOKMARK_BAR_CONFIG.ITEM_GAP}px;
  visibility: hidden;
  pointer-events: none;
`;

/**
 * 溢出按钮
 */
const OverflowButton = styled.button`
  width: 28px;
  height: 24px;
  flex: 0 0 auto;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${Color.White};
  cursor: pointer;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 书签项
 */
const BookmarkItemWrapper = styled.button`
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
  background: transparent;
  border: none;
  color: ${Color.White};

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 书签名称
 */
const BookmarkName = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.White};
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/**
 * 测量节点占位图标(尺寸与实际 favicon 一致,避免触发 favicon 请求)
 */
const MeasurePlaceholder = styled.span`
  width: 14px;
  height: 14px;
  display: inline-block;
  flex: 0 0 auto;
`;

/**
 * 菜单内容
 */
const MenuContent = styled.div`
  min-width: 168px;
  max-width: 260px;
  max-height: min(600px, calc(100vh - 96px));
  height: auto;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 6px;
  border-radius: 8px;
  background: ${EDGE_MENU_BACKGROUND};

  .ant-popover-content,
  .ant-popover-inner,
  .ant-popover-inner-content {
    background: ${EDGE_MENU_BACKGROUND} !important;
  }
`;

/**
 * 菜单按钮
 */
const MenuButton = styled.button`
  width: 100%;
  display: block;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: ${Color.White};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  text-align: left;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;

  &:hover {
    background: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 空状态
 */
const EmptyText = styled.span`
  color: ${Color.EdgeWhiteAlpha55};
  font-size: ${FontSize.XSmall};
`;

/**
 * 根据点击方式判断打开方式
 */
const resolveOpenDisposition = (
  event: React.MouseEvent,
): BookmarkOpenDisposition => {
  if (event.button === 1) {
    return 'background';
  }

  if (event.ctrlKey || event.metaKey) {
    return 'new-tab';
  }

  return 'current';
};

/**
 * 书签栏组件
 */
export const BookmarkBar = memo<BookmarkBarProps>(
  ({
    items,
    onOpenBookmark,
    onDeleteNode,
    onOpenManager,
    onReorder,
    getChildren,
    closeSignal,
    onMenuOpenChange,
  }) => {
    const visibleAreaRef = useRef<HTMLDivElement | null>(null);
    const measureItemRefs = useRef<Record<string, HTMLButtonElement | null>>(
      {},
    );
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(
      null,
    );
    const [folderMenu, setFolderMenu] = useState<FolderMenuState | null>(null);
    /**
     * 文件夹菜单锚点样式
     */
    const folderMenuAnchorStyle = useMemo<React.CSSProperties>(() => {
      return {
        position: 'fixed',
        left: folderMenu?.x ?? 0,
        top: folderMenu?.y ?? 0,
        width: 1,
        height: 1,
      };
    }, [folderMenu]);

    /**
     * 右键菜单锚点样式
     */
    const contextMenuAnchorStyle = useMemo<React.CSSProperties>(() => {
      return {
        position: 'fixed',
        left: contextMenu?.x ?? 0,
        top: contextMenu?.y ?? 0,
        width: 1,
        height: 1,
      };
    }, [contextMenu]);
    const [overflowMenu, setOverflowMenu] = useState<OverflowMenuState | null>(
      null,
    );
    const [visibleCount, setVisibleCount] = useState(items.length);

    /**
     * 可见书签
     */
    const visibleItems = useMemo(
      () => items.slice(0, visibleCount),
      [items, visibleCount],
    );

    /**
     * 溢出书签
     */
    const overflowItems = useMemo(
      () => items.slice(visibleCount),
      [items, visibleCount],
    );

    /**
     * 排序列表
     */
    const sortableItems = useMemo(
      () => visibleItems as SortableBookmarkItem[],
      [visibleItems],
    );

    /**
     * 关闭浮层
     */
    const closeMenus = useCallback(() => {
      setContextMenu(null);
      setFolderMenu(null);
      setOverflowMenu(null);
    }, []);

    /**
     * 同步菜单打开状态
     */
    useEffect(() => {
      onMenuOpenChange(Boolean(contextMenu || folderMenu || overflowMenu));
    }, [contextMenu, folderMenu, onMenuOpenChange, overflowMenu]);

    /**
     * 响应外部关闭信号
     */
    useEffect(() => {
      closeMenus();
    }, [closeMenus, closeSignal]);

    /**
     * 计算可见数量
     */
    useEffect(() => {
      const visibleArea = visibleAreaRef.current;

      if (!visibleArea) {
        return;
      }

      const calculateVisibleCount = () => {
        const overflowButtonWidth = 28 + BOOKMARK_BAR_CONFIG.ITEM_GAP;
        let availableWidth = visibleArea.clientWidth;
        let usedWidth = 0;
        let nextVisibleCount = items.length;

        for (const [index, item] of items.entries()) {
          const itemElement = measureItemRefs.current[item.id];
          const itemWidth = itemElement?.offsetWidth || 0;
          const nextWidth =
            usedWidth +
            itemWidth +
            (index > 0 ? BOOKMARK_BAR_CONFIG.ITEM_GAP : 0);

          if (nextWidth > availableWidth) {
            nextVisibleCount = index;
            break;
          }

          usedWidth = nextWidth;
        }

        if (nextVisibleCount < items.length) {
          availableWidth = Math.max(0, availableWidth - overflowButtonWidth);
          usedWidth = 0;
          nextVisibleCount = 0;

          for (const [index, item] of items.entries()) {
            const itemElement = measureItemRefs.current[item.id];
            const itemWidth = itemElement?.offsetWidth || 0;
            const nextWidth =
              usedWidth +
              itemWidth +
              (index > 0 ? BOOKMARK_BAR_CONFIG.ITEM_GAP : 0);

            if (nextWidth > availableWidth) {
              break;
            }

            usedWidth = nextWidth;
            nextVisibleCount = index + 1;
          }
        }

        setVisibleCount(nextVisibleCount);
      };

      calculateVisibleCount();

      const resizeObserver = new ResizeObserver(calculateVisibleCount);
      resizeObserver.observe(visibleArea);

      return () => {
        resizeObserver.disconnect();
      };
    }, [items]);

    /**
     * 点击书签
     */
    const handleBookmarkClick = useCallback(
      (bookmark: BookmarkLinkNode) =>
        (event: React.MouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          onOpenBookmark(bookmark, resolveOpenDisposition(event));
          closeMenus();
        },
      [closeMenus, onOpenBookmark],
    );

    /**
     * 点击文件夹
     */
    const handleFolderClick = useCallback(
      (folder: BookmarkFolderNode) =>
        (event: React.MouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          setFolderMenu({ x: rect.left, y: rect.bottom + 4, folder });
          setContextMenu(null);
          setOverflowMenu(null);
        },
      [],
    );

    /**
     * 中键打开书签
     */
    const handleAuxClick = useCallback(
      (bookmark: BookmarkLinkNode) =>
        (event: React.MouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          if (event.button === 1) {
            onOpenBookmark(bookmark, 'background');
          }
        },
      [onOpenBookmark],
    );

    /**
     * 打开右键菜单
     */
    const handleContextMenu = useCallback(
      (node: BookmarkNode | null) => (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenu({ x: event.clientX, y: event.clientY, node });
      },
      [],
    );

    /**
     * 打开书签栏右键菜单
     */
    const handleBookmarkBarContextMenu = useCallback(
      (event: React.MouseEvent) => {
        handleContextMenu(null)(event);
        setFolderMenu(null);
        setOverflowMenu(null);
      },
      [handleContextMenu],
    );

    /**
     * 打开溢出菜单
     */
    const handleOverflowClick = useCallback(
      (event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        setOverflowMenu({ x: rect.left, y: rect.bottom + 4 });
        setContextMenu(null);
        setFolderMenu(null);
      },
      [],
    );

    /**
     * 重排书签
     */
    const handleSetList = useCallback(
      (nextItems: SortableBookmarkItem[]) => {
        const isSameOrder =
          visibleItems.length === nextItems.length &&
          visibleItems.every((item, index) => item.id === nextItems[index]?.id);

        if (isSameOrder) {
          return;
        }

        const orderedVisibleIds = nextItems.map((item) => item.id);
        const orderedOverflowIds = overflowItems.map((item) => item.id);

        onReorder(orderedVisibleIds.concat(orderedOverflowIds));
      },
      [onReorder, overflowItems, visibleItems],
    );

    /**
     * 打开文件夹全部书签
     */
    const handleOpenFolderAll = useCallback(
      (folder: BookmarkFolderNode, disposition: BookmarkOpenDisposition) => {
        getChildren(folder.id).forEach((child) => {
          if (child.type === 'bookmark') {
            onOpenBookmark(child, disposition);
          }
        });
        closeMenus();
      },
      [closeMenus, getChildren, onOpenBookmark],
    );

    /**
     * 执行菜单操作
     */
    const runMenuAction = useCallback(
      (action: () => void) => {
        action();
        closeMenus();
      },
      [closeMenus],
    );

    /**
     * 保存测量节点
     */
    const setMeasureItemRef = useCallback(
      (nodeId: string) => (element: HTMLButtonElement | null) => {
        measureItemRefs.current[nodeId] = element;
      },
      [],
    );

    /**
     * 渲染节点
     */
    const renderNode = useCallback(
      (node: BookmarkNode) => {
        if (node.type === 'folder') {
          return (
            <BookmarkItemWrapper
              key={node.id}
              onClick={handleFolderClick(node)}
              onContextMenu={handleContextMenu(node)}
              title={node.title}
              type="button"
            >
              <FolderFilled style={{ color: Color.Folder, fontSize: 14 }} />
              <BookmarkName title={node.title}>{node.title}</BookmarkName>
            </BookmarkItemWrapper>
          );
        }

        return (
          <BookmarkItemWrapper
            key={node.id}
            onAuxClick={handleAuxClick(node)}
            onClick={handleBookmarkClick(node)}
            onContextMenu={handleContextMenu(node)}
            title={node.title}
            type="button"
          >
            <BookmarkFavicon
              pageUrl={node.url}
              fallbackIcon={node.icon}
              size={14}
            />
            <BookmarkName>{node.title}</BookmarkName>
          </BookmarkItemWrapper>
        );
      },
      [
        handleAuxClick,
        handleBookmarkClick,
        handleContextMenu,
        handleFolderClick,
      ],
    );

    /**
     * 渲染测量节点(仅用于宽度测量,使用占位符替代 BookmarkFavicon 避免触发 favicon 请求)
     */
    const renderMeasureNode = useCallback(
      (node: BookmarkNode) => {
        if (node.type === 'folder') {
          return (
            <BookmarkItemWrapper
              key={node.id}
              ref={setMeasureItemRef(node.id)}
              type="button"
            >
              <FolderFilled style={{ color: Color.Folder, fontSize: 14 }} />
              <BookmarkName>{node.title}</BookmarkName>
            </BookmarkItemWrapper>
          );
        }

        return (
          <BookmarkItemWrapper
            key={node.id}
            ref={setMeasureItemRef(node.id)}
            type="button"
          >
            <MeasurePlaceholder />
            <BookmarkName>{node.title}</BookmarkName>
          </BookmarkItemWrapper>
        );
      },
      [setMeasureItemRef],
    );

    /**
     * 渲染菜单节点列表
     */
    const renderMenuNodes = useCallback(
      (nodes: BookmarkNode[]) => {
        const createMenuNode = (node: BookmarkNode): React.ReactNode => {
          if (node.type === 'folder') {
            return (
              <Popover
                key={node.id}
                trigger="hover"
                placement="rightTop"
                arrow={false}
                destroyOnHidden
                styles={{
                  container: {
                    padding: 0,
                    background: EDGE_MENU_BACKGROUND,
                  },
                  root: {
                    maxHeight: 600,
                    height: 'auto',
                  },
                }}
                content={
                  <MenuContent onClick={(event) => event.stopPropagation()}>
                    {getChildren(node.id).map(createMenuNode)}
                  </MenuContent>
                }
              >
                <MenuButton
                  onContextMenu={handleContextMenu(node)}
                  title={node.title}
                  type="button"
                >
                  {node.title}
                </MenuButton>
              </Popover>
            );
          }

          return (
            <MenuButton
              key={node.id}
              onClick={() => {
                onOpenBookmark(node, 'current');
                closeMenus();
              }}
              onContextMenu={handleContextMenu(node)}
              title={node.title}
              type="button"
            >
              {node.title}
            </MenuButton>
          );
        };

        return nodes.map(createMenuNode);
      },
      [closeMenus, getChildren, handleContextMenu, onOpenBookmark],
    );

    /**
     * 文件夹菜单内容
     */
    const folderMenuContent = useMemo(() => {
      if (!folderMenu) {
        return null;
      }

      return (
        <MenuContent onClick={(event) => event.stopPropagation()}>
          {renderMenuNodes(getChildren(folderMenu.folder.id))}
        </MenuContent>
      );
    }, [folderMenu, getChildren, renderMenuNodes]);

    /**
     * 溢出菜单内容
     */
    const overflowMenuContent = useMemo(() => {
      return (
        <MenuContent onClick={(event) => event.stopPropagation()}>
          {renderMenuNodes(overflowItems)}
        </MenuContent>
      );
    }, [overflowItems, renderMenuNodes]);

    /**
     * 右键菜单内容
     */
    const contextMenuContent = useMemo(() => {
      if (!contextMenu) {
        return null;
      }

      return (
        <MenuContent onClick={(event) => event.stopPropagation()}>
          {contextMenu.node?.type === 'bookmark' && (
            <>
              <MenuButton
                onClick={() =>
                  runMenuAction(() =>
                    onOpenBookmark(
                      contextMenu.node as BookmarkLinkNode,
                      'current',
                    ),
                  )
                }
                type="button"
              >
                打开
              </MenuButton>
              <MenuButton
                onClick={() =>
                  runMenuAction(() =>
                    onOpenBookmark(
                      contextMenu.node as BookmarkLinkNode,
                      'new-tab',
                    ),
                  )
                }
                type="button"
              >
                在新标签页打开
              </MenuButton>
              <MenuButton
                onClick={() =>
                  runMenuAction(() =>
                    onDeleteNode((contextMenu.node as BookmarkNode).id),
                  )
                }
                type="button"
              >
                删除
              </MenuButton>
            </>
          )}
          {contextMenu.node?.type === 'folder' && (
            <>
              <MenuButton
                onClick={() =>
                  handleOpenFolderAll(
                    contextMenu.node as BookmarkFolderNode,
                    'new-tab',
                  )
                }
                type="button"
              >
                全部在新标签打开
              </MenuButton>
              <MenuButton
                onClick={() =>
                  runMenuAction(() =>
                    onDeleteNode((contextMenu.node as BookmarkNode).id),
                  )
                }
                type="button"
              >
                删除
              </MenuButton>
            </>
          )}
          {!contextMenu.node && (
            <>
              <MenuButton
                onClick={() => runMenuAction(onOpenManager)}
                type="button"
              >
                书签管理
              </MenuButton>
            </>
          )}
        </MenuContent>
      );
    }, [
      contextMenu,
      handleOpenFolderAll,
      onDeleteNode,
      onOpenBookmark,
      onOpenManager,
      runMenuAction,
    ]);

    return (
      <BookmarkBarWrapper
        onContextMenu={handleBookmarkBarContextMenu}
        onClick={closeMenus}
      >
        {items.length > 0 ? (
          <VisibleArea ref={visibleAreaRef}>
            <ReactSortable
              tag={SortableList}
              list={sortableItems}
              setList={handleSetList}
              forceFallback
            >
              {visibleItems.map(renderNode)}
            </ReactSortable>
          </VisibleArea>
        ) : (
          <EmptyText>暂无书签，点击星标收藏当前页面</EmptyText>
        )}

        <MeasureList>{items.map(renderMeasureNode)}</MeasureList>

        {overflowItems.length > 0 && (
          <Popover
            open={Boolean(overflowMenu)}
            onOpenChange={(open) => {
              if (!open) {
                setOverflowMenu(null);
              }
            }}
            trigger="click"
            placement="bottomRight"
            arrow={false}
            destroyOnHidden
            styles={{
              container: {
                padding: 0,
                height: 'auto',
                maxHeight: 'min(600px, calc(100vh - 96px))',
                overflow: 'hidden',
                background: EDGE_MENU_BACKGROUND,
              },
            }}
            content={overflowMenuContent}
          >
            <OverflowButton onClick={handleOverflowClick} type="button">
              <DownOutlined />
            </OverflowButton>
          </Popover>
        )}

        <Popover
          open={Boolean(folderMenu)}
          onOpenChange={(open) => {
            if (!open) {
              setFolderMenu(null);
            }
          }}
          trigger="click"
          placement="bottomLeft"
          arrow={false}
          destroyOnHidden
          styles={{
            container: {
              padding: 0,
              height: 'auto',
              maxHeight: 'min(600px, calc(100vh - 96px))',
              overflow: 'hidden',
              background: EDGE_MENU_BACKGROUND,
            },
          }}
          content={folderMenuContent}
        >
          <span style={folderMenuAnchorStyle} />
        </Popover>

        <Popover
          open={Boolean(contextMenu)}
          onOpenChange={(open) => {
            if (!open) {
              setContextMenu(null);
            }
          }}
          trigger="click"
          placement="bottomLeft"
          arrow={false}
          destroyOnHidden
          styles={{
            root: {
              maxHeight: 600,
            },
            container: {
              padding: 0,
              height: 'auto',
              maxHeight: 'min(600px, calc(100vh - 96px))',
              overflow: 'hidden',
              background: EDGE_MENU_BACKGROUND,
            },
          }}
          content={contextMenuContent}
        >
          <span style={contextMenuAnchorStyle} />
        </Popover>
      </BookmarkBarWrapper>
    );
  },
);

BookmarkBar.displayName = 'BookmarkBar';
