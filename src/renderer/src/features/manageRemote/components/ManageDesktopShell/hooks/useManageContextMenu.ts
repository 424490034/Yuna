import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import {
  useContextMenu,
  useDesktop,
} from '../../../providers';
import { useManageSettings } from '../../../providers';
import {
  MacContextMenuKeys,
  MacContextMenuConfigs,
  ManageDesktopMenus,
  MacContextActionKeys,
  type MacMenuItem,
} from '../../../consts';

/**
 * 综合管理页面桌面右键菜单处理钩子
 * 独立实现，使用 manageRemote 内部 providers 和 consts
 */
export const useManageContextMenu = () => {
  // info 右键菜单上下文：菜单显隐与各项开关状态
  const {
    showAt,
    showDesktopIcons,
    iconSize,
    macOSAudioVisualizationEnabled,
    macOSAudioVisualizationVariant,
    macOSAudioVisualizationAudioSource,
  } = useContextMenu();

  // info 桌面上下文：壁纸纯享模式状态
  const { isPureWallpaperMode } = useDesktop();

  // info 设置上下文：Dock 与菜单栏位置
  const { dockPosition, menuBarPosition } = useManageSettings();

  // info 在指定坐标和目标元素处触发右键菜单
  const triggerMenuAtPoint = useCallback(
    (x: number, y: number, targetEl?: HTMLElement) => {
      // info 优先使用传入的目标元素，否则从坐标查找
      const target = targetEl ?? (document.elementFromPoint(x, y) as HTMLElement);
      if (!target) return;

      // info 查找最近的菜单容器
      const menuTarget = target.closest('[data-menu]') as HTMLElement;
      if (!menuTarget) return;

      // info 获取菜单键
      const menuKey = menuTarget.dataset.menu as MacContextMenuKeys;
      if (!menuKey || !MacContextMenuConfigs[menuKey]) return;

      // info 提取 dataset 附加参数
      const dataset = menuTarget.dataset
        ? (Object.assign({}, menuTarget.dataset) as Record<string, string>)
        : undefined;

      // info 桌面菜单使用白名单，其他菜单暂不支持
      const srcItems: MacMenuItem[] =
        menuKey === MacContextMenuKeys.Desktop ? ManageDesktopMenus : [];

      // info 递归处理菜单项，注入 checked 状态
      const processItems = (data: MacMenuItem[]): MacMenuItem[] => {
        const mapItems = (list: MacMenuItem[]): MacMenuItem[] =>
          list.map((it) => {
            // info 递归处理子菜单
            const children = it.children ? mapItems(it.children) : undefined;
            let checked = it.checked;
            const dot = it.dot;

            // info 根据动作设置选中状态
            if (it.action === MacContextActionKeys.ControlOpen)
              checked = isPureWallpaperMode;
            else if (it.action === MacContextActionKeys.ControlHidden)
              checked = !isPureWallpaperMode;
            else if (it.action === MacContextActionKeys.DeskToggleIcons)
              checked = showDesktopIcons;
            else if (it.action === MacContextActionKeys.AudioVisualizationOpen)
              checked = macOSAudioVisualizationEnabled;
            else if (it.action === MacContextActionKeys.AudioVisualizationClose)
              checked = !macOSAudioVisualizationEnabled;

            // info 图标大小选中状态
            if (it.action === MacContextActionKeys.ChangeIconSize) {
              checked = it.payload === iconSize;
            }
            // info 可视化变体选中状态
            if (
              it.action === MacContextActionKeys.AudioVisualizationVariantChange
            ) {
              checked = it.payload === macOSAudioVisualizationVariant;
            }
            // info 音频来源选中状态
            if (
              it.action ===
              MacContextActionKeys.AudioVisualizationAudioSourceChange
            ) {
              checked = it.payload === macOSAudioVisualizationAudioSource;
            }
            // info Dock 位置选中状态
            if (it.action === MacContextActionKeys.DockPositionChange) {
              checked = it.payload === dockPosition;
            }
            // info 菜单栏位置选中状态
            if (it.action === MacContextActionKeys.MenuBarPositionChange) {
              checked = it.payload === menuBarPosition;
            }

            // info 合并 dataset 参数
            let params = it.params;
            if (dataset) {
              const { ...rest } = dataset;
              params = {
                ...params,
                ...rest,
              };
            }

            return { ...it, checked, dot, children, params };
          });
        return mapItems(data);
      };

      // info 处理菜单项并显示
      const items = processItems(srcItems);

      showAt(
        { x, y, button: 'right', dataset },
        items,
        MacContextMenuConfigs[menuKey],
      );
    },
    [
      showAt,
      isPureWallpaperMode,
      showDesktopIcons,
      iconSize,
      macOSAudioVisualizationEnabled,
      macOSAudioVisualizationVariant,
      macOSAudioVisualizationAudioSource,
      dockPosition,
      menuBarPosition,
    ],
  );

  // info 桌面右键菜单事件处理
  const onContextMenu = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      e.preventDefault();

      const target = e.target as HTMLElement;
      triggerMenuAtPoint(e.clientX, e.clientY, target);
    },
    [triggerMenuAtPoint],
  );

  return { onContextMenu, triggerMenuAtPoint };
};
