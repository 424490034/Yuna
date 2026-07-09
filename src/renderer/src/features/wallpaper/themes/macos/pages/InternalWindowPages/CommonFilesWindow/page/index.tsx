import { Image } from 'antd';
import { UIEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  CommonFileItem,
  CommonFilesRootType,
} from '../../../../../../../../apis/commonFiles';
import { useWindowViewMode } from '../../../../providers';
import { InternalAppParams } from '../../../../providers/DesktopContext';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { CommonFilesBreadcrumb } from './components/CommonFilesBreadcrumb';
import { CommonFilesGrid } from './components/CommonFilesGrid';
import {
  COMMON_FILES_PREVIEW_PORTAL_ID,
} from './components/CommonFilesPreviewIcon';
import { CommonFilesRootOptions } from './consts/roots';
import { useCommonFilesContextMenu } from './hooks/useCommonFilesContextMenu';
import { useCommonFilesDrag } from './hooks/useCommonFilesDrag';
import { useCommonFilesModel } from './hooks/useCommonFilesModel';
import { useCommonFilesPaste } from './hooks/useCommonFilesPaste';
import { commonFilePathToUrl } from './utils/fileUrl';
import { sortCommonFileItems } from './utils/sort';
import { InternalWindowSurface } from '../../components/InternalWindowSurface';

// info 内容延迟渲染时间
const ContentRenderDelay = 360;

// info 常用文件页面参数
export type CommonFilesWindowPageProps = {
  params?: InternalAppParams<{ rootType?: CommonFilesRootType }>;
};

// info 常用文件内部窗口页面
export const CommonFilesWindowPage = ({
  params,
}: CommonFilesWindowPageProps) => {
  const initialRootType =
    (params?.rootType as CommonFilesRootType | undefined) ??
    CommonFilesRootOptions[0].rootType;
  const [selectedRootType, setSelectedRootType] =
    useState<CommonFilesRootType>(initialRootType);
  const [selectedPath, setSelectedPath] = useState('');
  const [canRenderContent, setCanRenderContent] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const gridViewportRef = useRef<HTMLDivElement>(null);
  const scrollFrameRef = useRef(0);
  const pendingScrollTopRef = useRef(0);
  const {
    desktopFileViewMode,
    setDesktopFileViewMode,
    commonFilesSortState,
    setCommonFilesSortState,
  } = useWindowViewMode();
  const {
    breadcrumbs,
    currentPath,
    dropCommonFiles,
    enterFolder,
    initRoot,
    items,
    loadList,
    loading,
    openCommonFile,
    pasteClipboardToCurrentPath,
    previewItem,
    removeCommonFile,
    rootOption,
    setPreviewItem,
  } = useCommonFilesModel(selectedRootType);
  const { dragHandlers, isDragging } = useCommonFilesDrag(dropCommonFiles);
  const { pasteHandlers } = useCommonFilesPaste({
    shellRef,
    onPasteClipboard: pasteClipboardToCurrentPath,
  });
  const sortedItems = useMemo(() => {
    return sortCommonFileItems(items, commonFilesSortState);
  }, [commonFilesSortState, items]);
  const { handleItemContextMenu, handleShellContextMenu } =
    useCommonFilesContextMenu({
      currentPath,
      selectedRootType,
      desktopFileViewMode,
      commonFilesSortState,
      setSelectedRootType,
      setDesktopFileViewMode,
      setCommonFilesSortState,
      enterFolder,
      openCommonFile,
      pasteClipboardToCurrentPath,
      removeCommonFile,
    });

  // info 文件内容是否可以展示
  const shouldRenderContent = useMemo(() => {
    return canRenderContent && !loading;
  }, [canRenderContent, loading]);

  // info 文件虚拟列表视口信息
  const virtualViewport = useMemo(() => {
    return {
      height: viewportHeight,
      scrollTop,
      width: viewportWidth,
    };
  }, [scrollTop, viewportHeight, viewportWidth]);

  // info 同步文件展示区尺寸
  const syncGridViewportSize = useCallback(() => {
    const element = gridViewportRef.current;

    if (!element) return;

    // info 下一次文件展示区宽度
    const nextWidth = element.clientWidth;
    // info 下一次文件展示区高度
    const nextHeight = element.clientHeight;

    setViewportWidth((prevWidth) =>
      prevWidth === nextWidth ? prevWidth : nextWidth,
    );
    setViewportHeight((prevHeight) =>
      prevHeight === nextHeight ? prevHeight : nextHeight,
    );
  }, []);

  // info 同步文件展示区滚动位置
  const handleGridViewportScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    pendingScrollTopRef.current = event.currentTarget.scrollTop;

    if (scrollFrameRef.current) return;

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = 0;
      setScrollTop((prevScrollTop) =>
        prevScrollTop === pendingScrollTopRef.current
          ? prevScrollTop
          : pendingScrollTopRef.current,
      );
    });
  }, []);

  // info 同步外部常用目录参数
  useEffect(() => {
    setSelectedRootType(initialRootType);
  }, [initialRootType]);

  // info 初始化常用目录
  const initRootRef = useRef(initRoot);
  initRootRef.current = initRoot;

  useEffect(() => {
    initRootRef.current();
  }, [selectedRootType]);

  // info 延迟首屏内容渲染
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCanRenderContent(true);
    }, ContentRenderDelay);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  // info 监听文件展示区尺寸变化
  useEffect(() => {
    const element = gridViewportRef.current;

    if (!element) return;

    syncGridViewportSize();
    const observer = new ResizeObserver(syncGridViewportSize);
    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [syncGridViewportSize]);

  // info 卸载时清理滚动帧
  useEffect(() => {
    return () => {
      if (!scrollFrameRef.current) return;

      window.cancelAnimationFrame(scrollFrameRef.current);
    };
  }, []);

  // info 目录切换后清空选中项
  useEffect(() => {
    setSelectedPath('');
    pendingScrollTopRef.current = 0;
    setScrollTop(0);
    gridViewportRef.current?.scrollTo({ top: 0 });
  }, [currentPath]);

  // info 选中文件项
  const handleSelectItem = useCallback((item: CommonFileItem) => {
    setSelectedPath(item.path);
  }, []);

  // info 打开文件项
  const handleOpenItem = useCallback(
    (item: CommonFileItem, mode?: 'system' | 'preview') => {
      openCommonFile(item, mode);
    },
    [openCommonFile],
  );

  return (
    <Shell
      variant="files"
      onContextMenu={handleShellContextMenu}
      {...dragHandlers}
    >
      <ContentWrap ref={shellRef} tabIndex={0} {...pasteHandlers}>
        <TopBar>
          <RootLabel>
            <RootDot />
            {rootOption.label}
          </RootLabel>
          <CommonFilesBreadcrumb items={breadcrumbs} onOpenPath={loadList} />
        </TopBar>

        <GridViewport ref={gridViewportRef} onScroll={handleGridViewportScroll}>
          {shouldRenderContent ? (
            <CommonFilesGrid
              items={sortedItems}
              selectedPath={selectedPath}
              viewMode={desktopFileViewMode}
              viewport={virtualViewport}
              onSelect={handleSelectItem}
              onOpen={handleOpenItem}
              onContextMenu={handleItemContextMenu}
            />
          ) : (
            <StatusText>正在加载文件</StatusText>
          )}
        </GridViewport>

        <PreviewPortal id={COMMON_FILES_PREVIEW_PORTAL_ID} />

        <PathHint>{currentPath || '正在定位常用目录'}</PathHint>

        {isDragging ? <DropLayer>松手放入当前目录</DropLayer> : null}
      </ContentWrap>

      <Image
        src={
          previewItem?.previewPath
            ? commonFilePathToUrl(previewItem.previewPath)
            : ''
        }
        alt={previewItem?.name ?? '图片预览'}
        style={{ display: 'none' }}
        preview={{
          visible: !!previewItem,
          src: previewItem?.previewPath
            ? commonFilePathToUrl(previewItem.previewPath)
            : '',
          onVisibleChange: (visible) => {
            if (!visible) setPreviewItem(null);
          },
        }}
      />
    </Shell>
  );
};

const Shell = styled(InternalWindowSurface)`
  color: var(--theme-window-text-primary);
`;

const ContentWrap = styled.div`
  position: relative;
  z-index: 1;
  height: 100%;
  outline: none;
  display: flex;
  flex-direction: column;
  padding: 28px 42px 22px;
`;

const TopBar = styled.div`
  position: sticky;
  top: 0;
  z-index: 2;
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 8px 14px;
  border: 1px solid var(--theme-window-border);
  border-radius: 16px;
  background: var(--theme-window-surface-strong);
  box-shadow: inset 0 1px 0 var(--theme-window-highlight);
`;

const RootLabel = styled.div`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--theme-window-text-primary);
  font-size: ${FontSize.Large};
`;

const RootDot = styled.span`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--theme-accent);
  box-shadow: 0 0 16px var(--theme-accent);
`;

const GridViewport = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 26px 0 8px;
  overscroll-behavior: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
`;

// info 悬浮预览根容器
const PreviewPortal = styled.div`
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
`;

const StatusText = styled.div`
  padding: 48px 0;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Medium};
  text-align: center;
`;

const PathHint = styled.div`
  min-height: 22px;
  padding-top: 8px;
  overflow: hidden;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const DropLayer = styled.div`
  position: absolute;
  inset: 16px;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed color-mix(in srgb, var(--theme-accent) 58%, transparent);
  border-radius: 22px;
  color: var(--theme-window-text-primary);
  background: color-mix(in srgb, var(--theme-accent) 16%, transparent);
  font-size: ${FontSize.XLarge};
  pointer-events: none;
`;
