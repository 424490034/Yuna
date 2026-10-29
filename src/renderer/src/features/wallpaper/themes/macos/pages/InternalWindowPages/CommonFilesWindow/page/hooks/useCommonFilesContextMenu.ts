import { Modal } from 'antd';
import { MouseEvent, useCallback, useMemo } from 'react';
import {
  CommonFileItem,
  CommonFilesRootType,
} from '../../../../../../../../../apis/commonFiles';
import { useOpenDeskAppExplore } from '../../../../../../../../../apis/contextMenu/desktopApp';
import {
  CommonFilesSortDirection,
  CommonFilesSortKey,
  CommonFilesSortState,
  DesktopFileViewMode,
  MacMenuActionHandler,
  MacMenuItem,
  useContextMenu,
} from '../../../../../providers';
import { CommonFilesRootOptions } from '../consts/roots';
import {
  CommonFilesMenuConfig,
  createCommonFilesItemMenuItems,
  createCommonFilesRootMenu,
  createCommonFilesShellMenuItems,
  createCommonFilesSortMenu,
  createCommonFilesViewModeMenu,
} from '../../../../../consts/contextMenu/commonFiles';
import { MacContextActionKeys } from '../../../../../consts/contextMenu/contextMenuKeys';

// info 常用文件菜单 Hook 参数
export type UseCommonFilesContextMenuProps = {
  currentPath: string;
  selectedRootType: CommonFilesRootType;
  desktopFileViewMode: DesktopFileViewMode;
  commonFilesSortState: CommonFilesSortState;
  setSelectedRootType: (rootType: CommonFilesRootType) => void;
  setDesktopFileViewMode: (viewMode: DesktopFileViewMode) => void;
  setCommonFilesSortState: (sortState: CommonFilesSortState) => void;
  enterFolder: (item: CommonFileItem) => void | Promise<void>;
  openCommonFile: (
    item: CommonFileItem,
    mode?: 'system' | 'preview',
  ) => void | Promise<void>;
  pasteClipboardToCurrentPath: () => void | Promise<void>;
  removeCommonFile: (item: CommonFileItem) => void | Promise<void>;
};

// info 常用文件全局菜单复用 Hook
export const useCommonFilesContextMenu = ({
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
}: UseCommonFilesContextMenuProps) => {
  const { showAt } = useContextMenu();
  const [, openExplorer] = useOpenDeskAppExplore();

  // info 常用目录切换菜单
  const rootMenu = useMemo<MacMenuItem>(() => {
    return createCommonFilesRootMenu({
      rootOptions: CommonFilesRootOptions,
      selectedRootType,
    });
  }, [selectedRootType]);

  // info 查看方式切换菜单
  const viewModeMenu = useMemo<MacMenuItem>(() => {
    return createCommonFilesViewModeMenu(desktopFileViewMode);
  }, [desktopFileViewMode]);

  // info 排序方式切换菜单
  const sortMenu = useMemo<MacMenuItem>(() => {
    return createCommonFilesSortMenu({
      selectedSortKey: commonFilesSortState.key,
      selectedSortDirection: commonFilesSortState.direction,
    });
  }, [commonFilesSortState]);

  // info 空白区域菜单项
  const shellMenuItems = useMemo<MacMenuItem[]>(() => {
    return createCommonFilesShellMenuItems({
      currentPath,
      rootMenu,
      viewModeMenu,
      sortMenu,
    });
  }, [currentPath, rootMenu, sortMenu, viewModeMenu]);

  // info 删除文件项确认
  const showRemoveConfirm = useCallback(
    (item: CommonFileItem) => {
      const handleOk = () => removeCommonFile(item);

      Modal.confirm({
        title: `确认删除「${item.name}」？`,
        content: '删除后将从当前目录移除，请确认后继续。',
        okText: '删除',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: handleOk,
        // info 挂当前壁纸窗口容器，避免多窗口场景被其他窗口遮挡
        getContainer: () => document.getElementById('desktopsApp') ?? document.body,
      });
    },
    [removeCommonFile],
  );

  // info 创建局部菜单动作处理器
  const createActionHandler = useCallback(
    (targetItem?: CommonFileItem): MacMenuActionHandler => {
      const handleMenuAction: MacMenuActionHandler = (menuItem) => {
        if (menuItem.action === MacContextActionKeys.CommonFilesRootChange) {
          const nextRootType = menuItem.payload as
            | CommonFilesRootType
            | undefined;

          if (nextRootType) setSelectedRootType(nextRootType);

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesViewModeChange) {
          const nextViewMode = menuItem.payload as
            | DesktopFileViewMode
            | undefined;

          if (nextViewMode) setDesktopFileViewMode(nextViewMode);

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesSortKeyChange) {
          const nextSortKey = menuItem.payload as CommonFilesSortKey | undefined;

          if (nextSortKey) {
            setCommonFilesSortState({
              ...commonFilesSortState,
              key: nextSortKey,
            });
          }

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesSortDirectionChange) {
          const nextSortDirection = menuItem.payload as
            | CommonFilesSortDirection
            | undefined;

          if (nextSortDirection) {
            setCommonFilesSortState({
              ...commonFilesSortState,
              direction: nextSortDirection,
            });
          }

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesExploreCurrent) {
          if (currentPath)
            openExplorer({ data: { path: currentPath, select: false } });

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesPasteClipboard) {
          pasteClipboardToCurrentPath();

          return 'handled';
        }

        if (!targetItem) return 'ignore';

        if (menuItem.action === MacContextActionKeys.CommonFilesExploreItem) {
          openExplorer({ data: { path: targetItem.path, select: true } });

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesEnter) {
          enterFolder(targetItem);

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesOpen) {
          openCommonFile(targetItem);

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesOpenSystem) {
          openCommonFile(targetItem, 'system');

          return 'handled';
        }

        if (menuItem.action === MacContextActionKeys.CommonFilesRemove) {
          showRemoveConfirm(targetItem);

          return 'handled';
        }

        return 'ignore';
      };

      return handleMenuAction;
    },
    [
      commonFilesSortState,
      currentPath,
      enterFolder,
      openCommonFile,
      openExplorer,
      pasteClipboardToCurrentPath,
      setCommonFilesSortState,
      setDesktopFileViewMode,
      setSelectedRootType,
      showRemoveConfirm,
    ],
  );

  // info 打开文件项右键菜单
  const handleItemContextMenu = useCallback(
    (event: MouseEvent<HTMLButtonElement>, item: CommonFileItem) => {
      event.preventDefault();
      event.stopPropagation();
      showAt(
        { x: event.clientX, y: event.clientY, button: 'right' },
        createCommonFilesItemMenuItems({
          currentPath,
          isFolder: item.kind === 'folder',
          rootMenu,
          viewModeMenu,
          sortMenu,
        }),
        CommonFilesMenuConfig,
        createActionHandler(item),
      );
    },
    [
      createActionHandler,
      currentPath,
      rootMenu,
      showAt,
      sortMenu,
      viewModeMenu,
    ],
  );

  // info 打开窗口空白右键菜单
  const handleShellContextMenu = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      showAt(
        { x: event.clientX, y: event.clientY, button: 'right' },
        shellMenuItems,
        CommonFilesMenuConfig,
        createActionHandler(),
      );
    },
    [createActionHandler, shellMenuItems, showAt],
  );

  return {
    handleItemContextMenu,
    handleShellContextMenu,
  };
};
