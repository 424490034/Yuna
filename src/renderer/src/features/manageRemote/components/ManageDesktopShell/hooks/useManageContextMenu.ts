import { useCallback, useEffect, useState } from 'react';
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
import { useGetCodeCliConfigsLite } from '../../../../../apis/aiRuntime/codeCli';
import { useProjectList } from '../../../../../features/project/apis/project';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../shared/data/presets/codeCliTools';
import type {
  CodeCli,
  CodeCliConfigs,
} from '../../../../../../../shared/types/codeCli';
import type { ProjectModel } from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';

// info 编码 CLI 三级子菜单的最大滚动高度（项目多时菜单过长滚动展示）
const CODE_CLI_SUB_MENU_MAX_HEIGHT = 450;

// info 从编码 CLI 配置快照与项目列表构建已安装工具三级菜单：
// info 每个工具下第一项为「直接打开」，其余为项目列表（在对应项目目录打开）
function buildCodeCliMenuItems(
  configs: CodeCliConfigs,
  projects: ProjectModel[],
): MacMenuItem[] {
  return Object.entries(configs)
    .filter(
      ([, state]) =>
        state &&
        (state.installStatus === 'installed' ||
          state.installStatus === 'installed-system'),
    )
    .map(([toolId]) => {
      const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
      return {
        label: preset?.name ?? toolId,
        maxHeight: CODE_CLI_SUB_MENU_MAX_HEIGHT,
        children: [
          {
            label: '直接打开',
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId },
          },
          ...projects.map((project) => ({
            label: project.projectName,
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId, projectId: project.id },
          })),
        ],
      };
    });
}

/**
 * 综合管理页面桌面右键菜单处理钩子
 * 独立实现，使用 manageRemote 内部 providers 和 consts
 */
export const useManageContextMenu = () => {
  // info 右键菜单上下文：菜单显隐与各项开关状态
  const {
    showAt,
    setItems,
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

  // info 已安装编码 CLI 配置快照（轻量，无系统探测）
  const [, fetchCodeCliConfigsLite] = useGetCodeCliConfigsLite();
  // info 项目列表（用于在项目目录打开编码 CLI）
  const [, fetchProjectList] = useProjectList(500);
  // info 已安装编码 CLI 三级子菜单（桌面右键时动态注入）
  const [installedCodeCliItems, setInstalledCodeCliItems] = useState<
    MacMenuItem[]
  >([]);

  // info 挂载时拉取一次已安装编码 CLI 与项目列表，构建完整三级子菜单
  useEffect(() => {
    void Promise.all([fetchCodeCliConfigsLite(), fetchProjectList()]).then(
      ([cliRes, projRes]) => {
        const configs = cliRes.data?.data;
        const list = projRes.data?.list;
        if (configs && Array.isArray(list)) {
          setInstalledCodeCliItems(buildCodeCliMenuItems(configs, list));
        }
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCodeCliConfigsLite, fetchProjectList]);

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
      let srcItems: MacMenuItem[] =
        menuKey === MacContextMenuKeys.Desktop ? ManageDesktopMenus : [];

      // info 桌面右键时注入已安装编码 CLI 子菜单（children 动态生成）
      if (menuKey === MacContextMenuKeys.Desktop) {
        srcItems = srcItems.map((it) =>
          it.label === '编码 CLI'
            ? { ...it, children: installedCodeCliItems }
            : it,
        );
      }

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

      // info 后台刷新已安装编码 CLI 列表与项目列表，菜单打开时同步更新「编码 CLI」子菜单
      void Promise.all([fetchCodeCliConfigsLite(), fetchProjectList()]).then(
        ([cliRes, projRes]) => {
          const configs = cliRes.data?.data;
          const list = projRes.data?.list;
          if (configs && Array.isArray(list)) {
            const next = buildCodeCliMenuItems(configs, list);
            setInstalledCodeCliItems(next);
            setItems(
              items.map((it) =>
                it.label === '编码 CLI' ? { ...it, children: next } : it,
              ),
            );
          }
        },
      );
    },
    [
      showAt,
      setItems,
      installedCodeCliItems,
      fetchCodeCliConfigsLite,
      fetchProjectList,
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
