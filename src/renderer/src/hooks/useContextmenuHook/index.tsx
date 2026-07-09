import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { ContextMenuKeys } from '../../consts/contextMenu';
import { MenuData, MenuDef, MenuDefState } from '../../reducers/menu';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { useTerminalContextMenu } from './useTerminalContextMenu';
import { useQueryProjectOrderOptions } from '../../apis/contextMenu/project';
import { useWinAppContextMenu } from './useWinAppContextMenus';
import { useDesktopContextMenu } from './useDesktopContextMenu';

export type ContextMenuPayloadType = string | Record<string, string | number>;

export type ContextMenuActionType = {
  type: string;
  payload?: ContextMenuPayloadType;
  order?: string;
  title?: string;
  params?: unknown;
};

type ContextmenuData = {
  menuData: MenuData;
  menu: MenuDefState;
  menus: MenuDef[];
  loading: boolean;
};

type ContextmenuFunc = {
  onContextMenuChange: (
    menuKey: ContextMenuKeys,
    action: ContextMenuActionType
  ) => Promise<boolean>;
};

type ContextmenuHookReturn = [ContextmenuData, ContextmenuFunc];

export const useContextmenuHook = (): ContextmenuHookReturn => {
  const menu: MenuDefState = useSelector((state: AllReducers) => state.menus);

  const [{ loading: getOrderLoading }, getProjectOrderOptions] =
    useQueryProjectOrderOptions(true);

  const [customMenus, setCustomMenus] = useState<MenuDef[]>([]);

  const menuData = menu.data[menu.opts as keyof typeof menu.menus] ?? [];

  const initMenus = menu.menus[menu.opts as keyof typeof menu.menus];

  const [{ onTerminalContextMenuChange }] = useTerminalContextMenu();

  const [{ onWinAppContextMenuChange }] = useWinAppContextMenu();

  const [{ onDesktopContextMenuChange }] = useDesktopContextMenu();

  const handleContextMenuChange = useCallback(
    async (
      menuKey: ContextMenuKeys,
      action: ContextMenuActionType
    ): Promise<boolean> => {
      // info 本处为定制逻辑 - 单独应用对应的逻辑处理
      const contextMenuChangeFunc = {
        [ContextMenuKeys.Terminal]: onTerminalContextMenuChange,
        [ContextMenuKeys.WinApp]: onWinAppContextMenuChange,
        [ContextMenuKeys.Desk]: onDesktopContextMenuChange,
      };

      const func =
        contextMenuChangeFunc[menuKey as keyof typeof contextMenuChangeFunc];
      if (func) {
        const result = await func(action);
        return result;
      } else {
        return false;
      }
    },
    [
      onDesktopContextMenuChange,
      onTerminalContextMenuChange,
      onWinAppContextMenuChange,
    ]
  );

  const handleGetCustomMenus = useDebouncedCallback(
    async (projectId: number) => {
      const { data } = await getProjectOrderOptions({
        data: {
          id: projectId,
        },
      });

      setCustomMenus(data);
    },
    300,
    {
      leading: true,
      trailing: false,
    }
  );

  useEffect(() => {
    if (
      !menu.hide &&
      menu.opts === ContextMenuKeys.Terminal &&
      menu.projectId
    ) {
      handleGetCustomMenus(menu.projectId);
    }
  }, [handleGetCustomMenus, menu.hide, menu.opts, menu.projectId]);

  const menus = useMemo(() => {
    if (menu.opts === ContextMenuKeys.Terminal) {
      return [...customMenus, ...initMenus];
    }

    return initMenus;
  }, [customMenus, initMenus, menu.opts]);

  const loading = useMemo(() => {
    return getOrderLoading;
  }, [getOrderLoading]);

  return [
    {
      menuData,
      menu,
      menus,
      loading,
    },
    { onContextMenuChange: handleContextMenuChange },
  ];
};
