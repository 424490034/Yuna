import { Image, message } from 'antd';
import type { MenuProps } from 'antd';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  DragEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import type { CommonFileItem, CommonFilesRootType } from '../../apis/commonFiles';
import { CommonFilesRootOptions } from './commonFiles/consts';
import type {
  CommonFilesSortState,
  DesktopFileViewMode,
} from './commonFiles/types';
import {
  DefaultSortState,
  DefaultViewMode,
} from './commonFiles/consts';
import { convertFilePath } from '../../utils/fileUrl';
import {
  downloadCommonFile,
  uploadCommonFiles,
} from '../../utils/commonFileActions';
import { CommonFilesGrid } from './commonFiles/components/CommonFilesGrid';
import { CommonFilesTopBar } from './commonFiles/components/CommonFilesTopBar';
import { useManageCommonFilesModel } from './commonFiles/useManageCommonFilesModel';
import { sortCommonFileItems } from './commonFiles/utils/sort';
import {
  Container,
  GridViewport,
  HiddenPreviewWrap,
  PathHint,
  StateHint,
} from './ManageCommonFiles.styles';
import { DropLayer } from './commonFiles/components/DropLayer';
import { CommonFilesContextMenu } from './commonFiles/components/CommonFilesContextMenu';

// info 常用文件管理窗口
export const ManageCommonFiles = () => {
  // info 当前选中的根目录类型
  const [selectedRootType, setSelectedRootType] = useState<CommonFilesRootType>(
    CommonFilesRootOptions[0].rootType,
  );
  // info 当前文件视图模式
  const [desktopFileViewMode, setDesktopFileViewMode] =
    useState<DesktopFileViewMode>(DefaultViewMode);
  // info 当前排序状态（固定默认排序）
  const [commonFilesSortState] = useState<CommonFilesSortState>(DefaultSortState);
  // info 当前选中文件路径
  const [selectedPath, setSelectedPath] = useState('');
  // info 视口宽度
  const [viewportWidth, setViewportWidth] = useState(0);
  // info 视口高度
  const [viewportHeight, setViewportHeight] = useState(0);
  // info 滚动条位置
  const [scrollTop, setScrollTop] = useState(0);
  // info 是否正在上传文件
  const [uploading, setUploading] = useState(false);
  // info 上传进度（0-100）
  const [uploadProgress, setUploadProgress] = useState(0);
  // info 是否显示拖拽遮罩
  const [dropActive, setDropActive] = useState(false);
  // info 拖拽计数（用于正确处理 dragenter/dragleave 嵌套事件）
  const dragCounterRef = useRef(0);
  // info 右键菜单触发位置（屏幕坐标）
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  // info 右键菜单关联的文件项
  const [contextMenuItem, setContextMenuItem] = useState<CommonFileItem | null>(
    null,
  );

  const model = useManageCommonFilesModel(selectedRootType);

  // info 解构 model 中的方法，作为 useCallback 的稳定依赖
  const {
    items,
    loading,
    currentPath,
    breadcrumbs,
    previewItem,
    initRoot,
    openPath,
    refreshList,
    setPreviewItem,
  } = model;

  // info 滚动容器引用
  const viewportRef = useRef<HTMLDivElement>(null);
  // info rAF 句柄引用
  const rafRef = useRef(0);
  // info initRoot 函数引用化，避免 useEffect 依赖函数引用
  const initRootRef = useRef(initRoot);
  initRootRef.current = initRoot;
  // info refreshList 引用化
  const refreshListRef = useRef(refreshList);
  refreshListRef.current = refreshList;

  // info 根目录切换时重新初始化
  useEffect(() => {
    setSelectedPath('');
    void initRootRef.current();
  }, [selectedRootType]);

  // info 视口尺寸与滚动监听（rAF 节流）
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;

    const measure = () => {
      setViewportWidth(node.clientWidth);
      setViewportHeight(node.clientHeight);
    };
    measure();

    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(node);

    const handleScroll = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        setScrollTop(node.scrollTop);
      });
    };
    node.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      resizeObserver.disconnect();
      node.removeEventListener('scroll', handleScroll);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, []);

  // info 排序后的文件列表
  const sortedItems = useMemo(() => {
    return sortCommonFileItems(items, commonFilesSortState);
  }, [commonFilesSortState, items]);

  // info 虚拟视口信息
  const viewport = useMemo(
    () => ({ width: viewportWidth, height: viewportHeight, scrollTop }),
    [viewportHeight, viewportWidth, scrollTop],
  );

  // info 预览图片地址
  const previewSrc = useMemo(() => {
    return convertFilePath(previewItem?.previewPath);
  }, [previewItem]);

  // info 选中文件项
  const handleSelect = useCallback((item: CommonFileItem) => {
    setSelectedPath(item.path);
  }, []);

  // info 双击打开文件项：文件夹进入目录，文件触发下载
  const handleOpen = useCallback(
    (item: CommonFileItem) => {
      if (item.kind === 'folder') {
        // info 文件夹：进入目录
        setSelectedPath('');
        void openPath(item.path);
        return;
      }

      // info 文件：触发下载
      void downloadCommonFile(item.path, item.name);
    },
    [openPath],
  );

  // info 右键菜单：记录位置和文件项
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, item: CommonFileItem) => {
      event.preventDefault();
      event.stopPropagation();
      setSelectedPath(item.path);
      setContextMenuItem(item);
      setContextMenuPos({ x: event.clientX, y: event.clientY });
    },
    [],
  );

  // info 关闭右键菜单
  const handleCloseContextMenu = useCallback(() => {
    setContextMenuPos(null);
    setContextMenuItem(null);
  }, []);

  // info 右键菜单点击处理
  const handleContextMenuItemClick = useCallback<NonNullable<MenuProps['onClick']>>(
    async ({ key }) => {
      const item = contextMenuItem;
      handleCloseContextMenu();
      if (!item) return;

      if (key === 'download') {
        if (item.kind === 'folder') {
          message.warning('暂不支持下载文件夹');
          return;
        }
        try {
          await downloadCommonFile(item.path, item.name);
          message.success('开始下载');
        } catch {
          message.error('下载失败');
        }
      }
    },
    [contextMenuItem, handleCloseContextMenu],
  );

  // info 面包屑跳转
  const handleOpenPath = useCallback(
    (path: string) => {
      setSelectedPath('');
      void openPath(path);
    },
    [openPath],
  );

  // info 切换根目录类型
  const handleChangeRootType = useCallback(
    (value: CommonFilesRootType) => {
      setSelectedRootType(value);
    },
    [],
  );

  // info 切换视图模式
  const handleChangeViewMode = useCallback(
    (value: DesktopFileViewMode) => {
      setDesktopFileViewMode(value);
    },
    [],
  );

  // info 关闭图片预览
  const handlePreviewVisibleChange = useCallback(
    (visible: boolean) => {
      if (!visible) setPreviewItem(null);
    },
    [setPreviewItem],
  );

  // info 拖拽进入视口
  const handleDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current += 1;
    if (event.dataTransfer.types.includes('Files')) {
      setDropActive(true);
    }
  }, []);

  // info 拖拽悬停视口
  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  // info 拖拽离开视口
  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setDropActive(false);
    }
  }, []);

  // info 拖拽释放：上传文件到当前目录
  const handleDrop = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      dragCounterRef.current = 0;
      setDropActive(false);

      const files = Array.from(event.dataTransfer.files);
      if (files.length === 0) return;

      if (!currentPath) {
        message.warning('当前目录无效');
        return;
      }

      setUploading(true);
      setUploadProgress(0);
      try {
        const result = await uploadCommonFiles(files, currentPath, (percent) => {
          setUploadProgress(percent);
        });
        const savedCount = result.savedPaths.length;
        if (savedCount > 0) {
          message.success(`成功上传 ${savedCount} 个文件`);
        }
        if (result.skippedFiles.length > 0) {
          message.warning(`跳过 ${result.skippedFiles.length} 个不支持的文件`);
        }
        await refreshListRef.current();
      } catch {
        message.error('上传失败');
      } finally {
        setUploading(false);
        setUploadProgress(0);
      }
    },
    [currentPath],
  );

  // info 右键菜单项
  const contextMenuItems = useMemo<MenuProps['items']>(() => {
    if (!contextMenuItem) return [];
    const isFolder = contextMenuItem.kind === 'folder';

    return [
      {
        key: 'download',
        label: isFolder ? '下载（暂不支持文件夹）' : '下载',
        disabled: isFolder,
      },
    ];
  }, [contextMenuItem]);

  return (
    <Container>
      <CommonFilesTopBar
        selectedRootType={selectedRootType}
        viewMode={desktopFileViewMode}
        breadcrumbs={breadcrumbs}
        onChangeRootType={handleChangeRootType}
        onChangeViewMode={handleChangeViewMode}
        onOpenPath={handleOpenPath}
      />
      <GridViewport
        ref={viewportRef}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {loading ? (
          <StateHint>加载中...</StateHint>
        ) : (
          <CommonFilesGrid
            items={sortedItems}
            selectedPath={selectedPath}
            viewMode={desktopFileViewMode}
            viewport={viewport}
            onSelect={handleSelect}
            onOpen={handleOpen}
            onContextMenu={handleContextMenu}
          />
        )}

        <DropLayer
          visible={dropActive}
          uploading={uploading}
          progress={uploadProgress}
        />

        <CommonFilesContextMenu
          items={contextMenuItems}
          onClick={handleContextMenuItemClick}
          position={contextMenuPos}
          onClose={handleCloseContextMenu}
        />
      </GridViewport>
      <PathHint>{currentPath || '加载中...'}</PathHint>
      <HiddenPreviewWrap>
        <Image
          src={previewSrc ?? ''}
          preview={{
            visible: Boolean(previewItem),
            src: previewSrc,
            onVisibleChange: handlePreviewVisibleChange,
          }}
        />
      </HiddenPreviewWrap>
    </Container>
  );
};
