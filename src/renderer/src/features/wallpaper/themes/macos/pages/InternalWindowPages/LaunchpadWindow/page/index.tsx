import {
  MouseEvent,
  UIEvent,
  WheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { motion, useReducedMotion } from 'framer-motion';
import { MacContextActionKeys } from '../../../../consts/contextMenu/contextMenuKeys';
import {
  MacContextMenuConfigs,
  MacContextMenuData,
  MacContextMenuKeys,
} from '../../../../consts/contextMenu';
import { LaunchpadViewModeOptions } from '../../../../consts/contextMenu/launchpad';
import {
  MacMenuItem,
  useContextMenu,
  useWindowViewMode,
} from '../../../../providers';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { useLaunchpadApps } from './hooks/useLaunchpadApps';
import { useLaunchpadCapacity } from './hooks/useLaunchpadCapacity';
import { useLaunchpadDrag } from './hooks/useLaunchpadDrag';
import { useLaunchpadLauncher } from './hooks/useLaunchpadLauncher';
import { LaunchpadGrid } from './components/LaunchpadGrid';
import { LaunchpadPagination } from './components/LaunchpadPagination';
import { LaunchpadSearch } from './components/LaunchpadSearch';
import { LaunchpadAppItem } from './types';
import { getLaunchpadPages } from './utils/pagination';
import { InternalWindowSurface } from '../../components/InternalWindowSurface';

const SCROLL_EDGE_THRESHOLD = 12;
const PAGE_WHEEL_THRESHOLD = 42;
const PAGE_SWITCH_COOLDOWN = 420;

export const LaunchpadWindowPage = () => {
  const shouldReduceMotion = useReducedMotion();
  const gridViewportRef = useRef<HTMLDivElement>(null);
  const lastPageSwitchTimeRef = useRef(0);
  const [pageIndex, setPageIndex] = useState(0);
  const { showAt } = useContextMenu();
  const { desktopAppViewMode } = useWindowViewMode();
  const { apps, isLoading } = useLaunchpadApps();
  const { openLaunchpadApp } = useLaunchpadLauncher();
  const { handleDragStart } = useLaunchpadDrag();
  const capacity = useLaunchpadCapacity({
    viewportRef: gridViewportRef,
    viewMode: desktopAppViewMode,
  });

  // info WacOS Launchpad 搜索（launchpad.rs:1034）：输入即过滤，隐藏分页
  const [searchText, setSearchText] = useState('');
  const filteredApps = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    if (!keyword) return apps;
    return apps.filter((app) => app.name.toLowerCase().includes(keyword));
  }, [apps, searchText]);
  const isSearching = searchText.trim().length > 0;

  const pages = useMemo(() => {
    // info 搜索态不分页：全部命中项排一页（macOS Launchpad 行为）
    if (isSearching) return [filteredApps];
    return getLaunchpadPages({ apps, pageSize: capacity });
  }, [apps, capacity, filteredApps, isSearching]);

  const hasResult = isSearching ? filteredApps.length > 0 : apps.length > 0;

  // info 搜索词变化时复位到第一页
  useEffect(() => {
    setPageIndex(0);
  }, [isSearching]);

  const safePageIndex = useMemo(() => {
    return Math.min(pageIndex, Math.max(pages.length - 1, 0));
  }, [pageIndex, pages.length]);

  // info 桌面应用查看方式菜单
  const viewModeMenu = useMemo<MacMenuItem>(() => {
    return {
      label: '查看方式',
      children: LaunchpadViewModeOptions.map((option) => ({
        label: option.label,
        action: MacContextActionKeys.LaunchpadViewModeChange,
        payload: option.value,
        checked: desktopAppViewMode === option.value,
      })),
    };
  }, [desktopAppViewMode]);

  const handleOpen = useCallback(
    (params: { app: LaunchpadAppItem }) => {
      openLaunchpadApp(params);
    },
    [openLaunchpadApp],
  );

  const handleContextMenu = useCallback(
    (params: {
      event: MouseEvent<HTMLButtonElement>;
      app: LaunchpadAppItem;
    }) => {
      params.event.preventDefault();
      params.event.stopPropagation();

      showAt(
        {
          x: params.event.clientX,
          y: params.event.clientY,
          button: 'right',
          dataset: {
            appId: params.app.id,
            appName: params.app.name,
            launchValue: params.app.launchValue,
            desktopLnkPath: params.app.desktopLnkPath ?? '',
            iconPath: params.app.iconPath,
            dockType: params.app.dockType,
            source: params.app.source,
            isPinnedToDock: String(params.app.isPinnedToDock),
          },
        },
        (
          [
            ...MacContextMenuData[MacContextMenuKeys.LaunchpadApp],
            { label: '', type: 'hr' },
            viewModeMenu,
          ] as MacMenuItem[]
        )
          .filter((menuItem) => {
            if (
              menuItem.action === MacContextActionKeys.LaunchpadAppAddToDock
            ) {
              return !params.app.isPinnedToDock;
            }

            if (
              menuItem.action ===
              MacContextActionKeys.LaunchpadAppRemoveFromDock
            ) {
              return params.app.isPinnedToDock;
            }

            if (menuItem.action === MacContextActionKeys.OpenExplorerPath) {
              return (
                params.app.source === 'desktop' &&
                Boolean(params.app.desktopLnkPath)
              );
            }

            return true;
          })
          .map((menuItem) => ({
            ...menuItem,
            params: {
              ...menuItem.params,
              appId: params.app.id,
              appName: params.app.name,
              launchValue: params.app.launchValue,
              desktopLnkPath: params.app.desktopLnkPath ?? '',
              iconPath: params.app.iconPath,
              dockType: params.app.dockType,
              source: params.app.source,
              isPinnedToDock: params.app.isPinnedToDock,
            },
          })),
        MacContextMenuConfigs[MacContextMenuKeys.LaunchpadApp],
      );
    },
    [showAt, viewModeMenu],
  );

  /** 切换页面，滚动复位统一由 useEffect 负责 */
  const handlePageChange = useCallback((nextPage: number) => {
    setPageIndex(nextPage);
  }, []);

  const switchPageByScroll = useCallback(
    (direction: 'next' | 'prev') => {
      const now = Date.now();

      if (now - lastPageSwitchTimeRef.current < PAGE_SWITCH_COOLDOWN) return;

      const nextPage =
        direction === 'next'
          ? Math.min(safePageIndex + 1, pages.length - 1)
          : Math.max(safePageIndex - 1, 0);

      if (nextPage === safePageIndex) return;

      lastPageSwitchTimeRef.current = now;
      setPageIndex(nextPage);
    },
    [pages.length, safePageIndex],
  );

  const handleGridWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      const viewport = event.currentTarget;
      const isScrollDown = event.deltaY > PAGE_WHEEL_THRESHOLD;
      const isScrollUp = event.deltaY < -PAGE_WHEEL_THRESHOLD;
      const isAtBottom =
        viewport.scrollTop + viewport.clientHeight >=
        viewport.scrollHeight - SCROLL_EDGE_THRESHOLD;
      const isAtTop = viewport.scrollTop <= SCROLL_EDGE_THRESHOLD;

      if (isScrollDown && isAtBottom) {
        event.preventDefault();
        switchPageByScroll('next');
        return;
      }

      if (isScrollUp && isAtTop) {
        event.preventDefault();
        switchPageByScroll('prev');
      }
    },
    [switchPageByScroll],
  );

  const handleGridScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    event.stopPropagation();
  }, []);

  // info 页面切换后滚动到顶部
  useEffect(() => {
    const viewport = gridViewportRef.current;
    if (!viewport) return;

    viewport.scrollTo({
      top: 0,
      behavior: shouldReduceMotion ? 'auto' : 'smooth',
    });
  }, [safePageIndex, shouldReduceMotion]);

  // info WacOS 编辑模式（launchpad.rs:1616）：长按图标进入 jiggle，点空白/翻页退出
  const [editMode, setEditMode] = useState(false);
  useEffect(() => {
    if (!editMode) return undefined;
    // 翻页时退出编辑态
    return () => setEditMode(false);
  }, [safePageIndex, editMode]);

  return (
    <LaunchpadShell variant="launchpad">
      <ContentWrap>
        {/* info WacOS 搜索框：顶部居中胶囊（launchpad.rs:1034-1036） */}
        <LaunchpadSearch value={searchText} onChange={setSearchText} />
        <GridViewport
          ref={gridViewportRef}
          onWheel={handleGridWheel}
          onScroll={handleGridScroll}
          onClick={() => {
            if (editMode) setEditMode(false);
          }}
        >
          {isLoading ? (
            <StatusText key="loading">正在加载应用</StatusText>
          ) : hasResult ? (
            /* info WacOS Launchpad 翻页：整屏横向滑动 spring(0.32,0.90)（launchpad.rs:250-258,1103），
               每页占满视口宽，x = -pageIndex·100%；reduce-motion 直接跳变 */
            <PageTrack
              animate={{ x: `-${safePageIndex * 100}%` }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : {
                      type: 'spring' as const,
                      stiffness: 386,
                      damping: 35,
                      mass: 1,
                    }
              }
            >
              {pages.map((pageApps, index) => (
                <PageTrackItem key={index} aria-hidden={index !== safePageIndex}>
                  <LaunchpadGrid
                    apps={pageApps}
                    viewMode={desktopAppViewMode}
                    onOpen={handleOpen}
                    onContextMenu={handleContextMenu}
                    onDragStart={handleDragStart}
                    editMode={editMode}
                    onEnterEditMode={() => setEditMode(true)}
                  />
                </PageTrackItem>
              ))}
            </PageTrack>
          ) : (
            <StatusText key="empty">
              {isSearching ? '没有找到相关应用' : '暂无应用'}
            </StatusText>
          )}
        </GridViewport>

        {/* info 搜索态隐藏分页圆点（macOS Launchpad 行为） */}
        {!isSearching && (
          <LaunchpadPagination
            pageCount={pages.length}
            currentPage={safePageIndex}
            onPageChange={handlePageChange}
          />
        )}
      </ContentWrap>
    </LaunchpadShell>
  );
};

const LaunchpadShell = styled(InternalWindowSurface)`
  color: var(--wacos-text-primary);
`;

/* info WacOS Launchpad（launchpad.rs:909-932）：壁纸模糊后叠黑色 0.22 veil；
   这里位于窗口内，用主 surface 上的半透明 veil 近似 */
const ContentWrap = styled.div`
  position: relative;
  z-index: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: 28px 42px 26px;
  background: linear-gradient(
    135deg,
    var(--theme-window-surface-soft),
    transparent
  );
  border-top: 1px solid var(--wacos-separator);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, var(--wacos-spec-hi));
`;

const GridViewport = styled.div`
  flex: 1;
  width: 100%;
  min-height: 0;
  display: block;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 22px 0 28px;
  overscroll-behavior: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
`;

const StatusText = styled.div`
  color: var(--wacos-text-secondary);
  font-size: ${FontSize.Medium};
`;

/* info WacOS 翻页轨道：横向并排整页，x 平移换页（launchpad.rs:1103 pages slide） */
const PageTrack = styled(motion.div)`
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  width: 100%;
  height: 100%;
`;

const PageTrackItem = styled.div`
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  min-height: 0;
`;
