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
import { useGetCodeCliConfigsLite } from '../../apis/aiRuntime/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../shared/data/presets/codeCliTools';
import type { CodeCli, CodeCliConfigs } from '../../../../shared/types/codeCli';
import {
  TerminalMenuActionType,
  TerminalMenuCodeCliLabel,
} from '../../consts/contextMenu/terminal';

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

// info 构建已安装编码 CLI 子菜单项（仅展示已安装工具名称，payload 为 toolId）
const buildCodeCliOpts = (
  configs: CodeCliConfigs,
): NonNullable<MenuDef['opts']> => {
  return Object.entries(configs)
    .filter(([, state]) => {
      return (
        state &&
        (state.installStatus === 'installed' ||
          state.installStatus === 'installed-system')
      );
    })
    .map(([toolId]) => {
      const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
      return {
        name: preset?.name ?? toolId,
        action: TerminalMenuActionType.SwitchCodeCli,
        payload: toolId,
      };
    });
};

export const useContextmenuHook = (): ContextmenuHookReturn => {
  const menu: MenuDefState = useSelector((state: AllReducers) => state.menus);

  const [{ loading: getOrderLoading }, getProjectOrderOptions] =
    useQueryProjectOrderOptions(true);

  const [customMenus, setCustomMenus] = useState<MenuDef[]>([]);

  // info 已安装编码 CLI 子菜单项（打开 Terminal 菜单时从 get-config-lite 动态拉取）
  const [codeCliOpts, setCodeCliOpts] = useState<NonNullable<MenuDef['opts']>>(
    [],
  );

  const [, fetchCodeCliConfigsLite] = useGetCodeCliConfigsLite();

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

  // info 打开 Terminal 右键菜单时拉取已安装编码 CLI，注入「编码 CLI」子菜单
  useEffect(() => {
    if (!menu.hide && menu.opts === ContextMenuKeys.Terminal) {
      void (async () => {
        try {
          const res = await fetchCodeCliConfigsLite();
          const configs = res.data?.data;
          if (configs) {
            setCodeCliOpts(buildCodeCliOpts(configs));
          }
        } catch {
          // info 拉取失败保留上次已安装列表，下次打开菜单重试
        }
      })();
    }
  }, [fetchCodeCliConfigsLite, menu.hide, menu.opts]);

  const menus = useMemo(() => {
    if (menu.opts === ContextMenuKeys.Terminal) {
      // info 将已安装编码 CLI 注入「编码 CLI」菜单项的子菜单
      const injected = initMenus.map((item) =>
        item.name === TerminalMenuCodeCliLabel
          ? { ...item, opts: codeCliOpts }
          : item,
      );

      return [...customMenus, ...injected];
    }

    return initMenus;
  }, [codeCliOpts, customMenus, initMenus, menu.opts]);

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
