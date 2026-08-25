import { useCallback } from 'react';
import { useDesktop, useContextMenu } from '../providers';
import type { MacMenuItem } from '../consts';
import { useManageSettings } from '../providers/ManageSettingsContext';
import { MacContextActionKeys } from '../consts/contextMenuKeys';
import {
  DockPosition,
  IconSize,
  SystemDockType,
} from '../consts/dock';
import { MenuBarPosition } from '../consts/menuBar';
import {
  type AudioFrequencySource,
  type AudioVisualizationVariant,
  AudioFrequencySourceKeys,
  AudioVisualizationVariantKeys,
} from '../consts/audioConsts';
import { useWallpaperMediaConfigContext } from '../providers/WallpaperMediaConfigContext';
import { DesktopPlayKeys } from '../../videoDesktop/consts/desktopPlay';
import { useContextMenuOpenCodeCliWithFeedback } from '../../../apis/contextMenu/basicsOrder';

// info 右键菜单动作处理结果类型
export type ManageContextActionResult = {
  type: 'handled' | 'component' | 'ignore' | 'close';
  componentItem?: MacMenuItem;
};

// info 综合管理右键菜单动作处理Hook
export const useManageContextAction = () => {
  // info 桌面上下文：壁纸纯享模式、打开内置应用、Dock项列表
  const { setPureWallpaperMode, openInternalApp, dockItems } = useDesktop();
  // info 右键菜单上下文：图标尺寸、桌面图标显隐、音频可视化配置
  const {
    setIconSize,
    setShowDesktopIcons,
    showDesktopIcons,
    setMacOSAudioVisualizationEnabled,
    setMacOSAudioVisualizationVariant,
    setMacOSAudioVisualizationAudioSource,
  } = useContextMenu();
  // info 设置上下文：Dock位置、菜单栏位置、更新设置
  const { dockPosition, menuBarPosition, updateSettings } = useManageSettings();

  // info 壁纸媒体配置上下文（本地播放控制）
  const {
    updateControl: updateLocalControl,
    wallpaperList,
    control: localControl,
  } = useWallpaperMediaConfigContext();

  // info 打开编码 CLI 并带上启动反馈（Web 托管型工具显示 loading toast）
  const openCodeCli = useContextMenuOpenCodeCliWithFeedback();

  // info 解析布局设置（Dock位置与菜单栏位置互斥，避免重叠）
  const resolveLayoutSettings = useCallback(
    (
      nextDockPosition?: DockPosition,
      nextMenuBarPosition?: MenuBarPosition,
    ) => {
      const hasNextDockPosition = typeof nextDockPosition !== 'undefined';
      const hasNextMenuBarPosition =
        typeof nextMenuBarPosition !== 'undefined';
      const resolvedDockPosition = nextDockPosition ?? dockPosition;
      const resolvedMenuBarPosition =
        nextMenuBarPosition ?? menuBarPosition;

      // info Dock与菜单栏在不同位置，各自保留
      if (
        String(resolvedDockPosition) !== String(resolvedMenuBarPosition)
      ) {
        return {
          dockPosition: resolvedDockPosition,
          menuBarPosition: resolvedMenuBarPosition,
        };
      }

      // info 仅Dock位置变化：菜单栏退让到旧Dock位置
      if (hasNextDockPosition && !hasNextMenuBarPosition) {
        return {
          dockPosition: resolvedDockPosition,
          menuBarPosition: String(dockPosition) as MenuBarPosition,
        };
      }

      // info 仅菜单栏位置变化：Dock退让到旧菜单栏位置
      if (!hasNextDockPosition && hasNextMenuBarPosition) {
        return {
          dockPosition: String(menuBarPosition) as DockPosition,
          menuBarPosition: resolvedMenuBarPosition,
        };
      }

      // info 默认：菜单栏跟随旧Dock位置
      return {
        dockPosition: resolvedDockPosition,
        menuBarPosition: String(dockPosition) as MenuBarPosition,
      };
    },
    [dockPosition, menuBarPosition],
  );

  // info 菜单动作处理函数
  const handleAction = useCallback(
    async (item: MacMenuItem): Promise<ManageContextActionResult> => {
      // info 禁用项或分割线不处理
      if (item.disabled || item.type === 'hr') {
        return { type: 'ignore' };
      }

      // info 处理特定上下文菜单动作
      switch (item.action) {
        // info 壁纸纯享模式 - 开启
        case MacContextActionKeys.ControlOpen:
          setPureWallpaperMode(true);
          return { type: 'handled' };

        // info 壁纸纯享模式 - 关闭
        case MacContextActionKeys.ControlHidden:
          setPureWallpaperMode(false);
          return { type: 'handled' };

        // info 切换图标大小
        case MacContextActionKeys.ChangeIconSize: {
          const size = item.payload as IconSize;
          if (size) {
            setIconSize(size);
          }
          return { type: 'handled' };
        }

        // info 显示/隐藏桌面图标
        case MacContextActionKeys.DeskToggleIcons: {
          setShowDesktopIcons(!showDesktopIcons);
          return { type: 'handled' };
        }

        // info 打开内置Dock应用（乐享壁纸等）
        case MacContextActionKeys.SystemDockOpen: {
          const appId = item.params?.lnkPath;
          if (typeof appId === 'string' && appId.length > 0) {
            const dockItem = dockItems.find((d) => d.id === appId);
            if (dockItem && dockItem.type === SystemDockType.YuanApp) {
              openInternalApp(dockItem);
            }
          }
          return { type: 'handled' };
        }

        // info Dock位置切换
        case MacContextActionKeys.DockPositionChange: {
          const position = item.payload as DockPosition | undefined;
          if (
            position &&
            Object.values(DockPosition).includes(position)
          ) {
            const nextSettings = resolveLayoutSettings(
              position,
              undefined,
            );
            await updateSettings(nextSettings);
          }
          return { type: 'handled' };
        }

        // info 菜单栏位置切换
        case MacContextActionKeys.MenuBarPositionChange: {
          const position = item.payload as MenuBarPosition | undefined;
          if (
            position &&
            Object.values(MenuBarPosition).includes(position)
          ) {
            const nextSettings = resolveLayoutSettings(
              undefined,
              position,
            );
            await updateSettings(nextSettings);
          }
          return { type: 'handled' };
        }

        // info 音频可视化 - 开启
        case MacContextActionKeys.AudioVisualizationOpen:
          setMacOSAudioVisualizationEnabled(true);
          return { type: 'handled' };

        // info 音频可视化 - 关闭
        case MacContextActionKeys.AudioVisualizationClose:
          setMacOSAudioVisualizationEnabled(false);
          return { type: 'handled' };

        // info 音频可视化样式切换
        case MacContextActionKeys.AudioVisualizationVariantChange: {
          const nextVariant = item.payload as
            | AudioVisualizationVariant
            | undefined;
          const variants = Object.values(
            AudioVisualizationVariantKeys,
          ) as AudioVisualizationVariant[];
          if (nextVariant && variants.includes(nextVariant)) {
            setMacOSAudioVisualizationVariant(nextVariant);
          }
          return { type: 'handled' };
        }

        // info 音频来源切换
        case MacContextActionKeys.AudioVisualizationAudioSourceChange: {
          const nextSource = item.payload as
            | AudioFrequencySource
            | undefined;
          const sources = Object.values(
            AudioFrequencySourceKeys,
          ) as AudioFrequencySource[];
          if (nextSource && sources.includes(nextSource)) {
            setMacOSAudioVisualizationAudioSource(nextSource);
          }
          return { type: 'handled' };
        }

        // info 上一壁纸（本地切换）
        case MacContextActionKeys.WallpaperPrev: {
          const playId = localControl.playId;
          const videoIndex = wallpaperList.findIndex((item) => item.id === playId);
          let prevVideo;
          if (videoIndex <= 0) {
            prevVideo = wallpaperList[wallpaperList.length - 1];
          } else {
            prevVideo = wallpaperList[videoIndex - 1];
          }
          if (prevVideo) {
            updateLocalControl({
              playId: prevVideo.id,
              playVideoPath: prevVideo.videoPath,
            });
          }
          return { type: 'handled' };
        }

        // info 下一壁纸（本地切换）
        case MacContextActionKeys.WallpaperNext: {
          const playId = localControl.playId;
          const videoIndex = wallpaperList.findIndex((item) => item.id === playId);
          let nextVideo;
          if (videoIndex === -1 || videoIndex === wallpaperList.length - 1) {
            nextVideo = wallpaperList[0];
          } else {
            nextVideo = wallpaperList[videoIndex + 1];
          }
          if (nextVideo) {
            updateLocalControl({
              playId: nextVideo.id,
              playVideoPath: nextVideo.videoPath,
            });
          }
          return { type: 'handled' };
        }

        // info 壁纸播放/暂停（本地控制）
        case MacContextActionKeys.WallpaperPlayPause: {
          const nextStatus = localControl.playStatus === DesktopPlayKeys.Pause
            ? DesktopPlayKeys.Play
            : DesktopPlayKeys.Pause;
          updateLocalControl({ playStatus: nextStatus });
          return { type: 'handled' };
        }

        // info 打开编码 CLI（直接打开或指定项目目录）
        case MacContextActionKeys.OpenCodeCli: {
          const toolId = item.params?.toolId;
          if (typeof toolId === 'string' && toolId) {
            const projectId =
              typeof item.params?.projectId === 'number'
                ? item.params.projectId
                : undefined;
            await openCodeCli(toolId, projectId);
          }
          return { type: 'handled' };
        }

        // info 刷新（关闭菜单即可，无额外操作）
        case MacContextActionKeys.Refresh:
          return { type: 'handled' };
      }

      return { type: 'close' };
    },
    [
      setPureWallpaperMode,
      openInternalApp,
      dockItems,
      setIconSize,
      setShowDesktopIcons,
      showDesktopIcons,
      setMacOSAudioVisualizationEnabled,
      setMacOSAudioVisualizationVariant,
      setMacOSAudioVisualizationAudioSource,
      updateSettings,
      resolveLayoutSettings,
      updateLocalControl,
      wallpaperList,
      localControl.playId,
      localControl.playStatus,
      openCodeCli,
    ],
  );

  return { handleAction };
};
